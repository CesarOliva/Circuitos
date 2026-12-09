from __future__ import annotations

import argparse
import base64
from collections import deque
import io
import json
import logging
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import torch
from PIL import Image, ImageOps, UnidentifiedImageError
from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor


ROOT = Path(__file__).resolve().parent
INPUT_DIR = ROOT / "input"
OUTPUT_DIR = ROOT / "output"
MODEL_DIR = ROOT / "models"
MODEL_ID = "IDEA-Research/grounding-dino-tiny"
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
BOARD_LABEL = "breadboard"
ARDUINO_LABEL = "arduino uno"
ARDUINO_MIN_SCORE = 0.42
PROMPTS = [
    "solderless breadboard",
    "axial resistor with colored bands",
    "LED bulb",
    "black rectangular microchip",
    "red DIP switch with white toggles",
    "jumper wire",
    "capacitor",
    "transistor",
    "buzzer",
    "diode",
    "potentiometer",
    "push button",
]
DETAIL_PROMPTS = [
    "axial resistor with colored bands",
    "LED bulb",
    "black rectangular microchip",
    "red DIP switch with white toggles",
    "jumper wire",
    "cylindrical electrolytic capacitor",
    "round ceramic disc capacitor",
    "black transistor",
    "tactile push button",
    "blue trimmer potentiometer",
    "black diode with a silver band",
]
LABELS = {
    "solderless breadboard": BOARD_LABEL,
    "breadboard": BOARD_LABEL,
    "arduino uno": ARDUINO_LABEL,
    "arduino uno circuit board": ARDUINO_LABEL,
    "resistor": "resistor",
    "bands": "resistor",
    "led": "led",
    "led bulb": "led",
    "yellow led bulb": "led",
    "capacitor": "capacitor",
    "integrated circuit chip": "integrated circuit",
    "integrated circuit": "integrated circuit",
    "black rectangular microchip": "integrated circuit",
    "transistor": "transistor",
    "buzzer": "buzzer",
    "diode": "diode",
    "switch": "switch",
    "red dip switch": "switch",
    "red dip switch white toggles": "switch",
    "red dip switch with white toggles": "switch",
    "dip switch": "switch",
    "microchip": "integrated circuit",
    "potentiometer": "potentiometer",
    "push button": "push button",
}


@dataclass(frozen=True)
class Detection:
    label: str
    score: float
    box: tuple[float, float, float, float]


def canonical_label(label: str) -> str | None:
    normalized = label.lower().strip().removesuffix(".")
    normalized = normalized.removeprefix("a ").removeprefix("an ")
    if {"wire", "jumper"}.intersection(normalized.split()):
        return "wire"
    if "axial resistor" in normalized:
        return "resistor"
    return LABELS.get(normalized)


def order_corners(points: np.ndarray) -> np.ndarray:
    points = np.asarray(points, dtype=np.float32).reshape(4, 2)
    sums = points.sum(axis=1)
    differences = np.diff(points, axis=1).ravel()
    ordered = np.array(
        [
            points[np.argmin(sums)],
            points[np.argmin(differences)],
            points[np.argmax(sums)],
            points[np.argmax(differences)],
        ],
        dtype=np.float32,
    )
    if len(np.unique(ordered, axis=0)) != 4:
        # At steep angles, one corner can be extreme on both diagonals.
        hull = cv2.convexHull(points, clockwise=False).reshape(-1, 2)
        if len(hull) != 4:
            raise ValueError("No se pudieron ordenar las cuatro esquinas del protoboard.")
        ordered = np.roll(hull, -int(np.argmin(hull.sum(axis=1))), axis=0)
    return ordered


def detect_board_corners(
    image_rgb: np.ndarray,
    board_box: tuple[float, float, float, float],
) -> np.ndarray:
    image_height, image_width = image_rgb.shape[:2]
    x1, y1, x2, y2 = board_box
    box_width = max(1, x2 - x1)
    box_height = max(1, y2 - y1)
    if box_height > box_width:
        corners = detect_board_corners(
            cv2.transpose(image_rgb), (y1, x1, y2, x2),
        )
        return order_corners(corners[:, ::-1])
    pad_x = max(12, int(box_width * 0.12))
    pad_y = max(12, int(box_height * 0.12))
    left = max(0, int(x1) - pad_x)
    top = max(0, int(y1) - pad_y)
    right = min(image_width, int(x2) + pad_x)
    bottom = min(image_height, int(y2) + pad_y)
    crop = image_rgb[top:bottom, left:right]
    if crop.size == 0:
        raise ValueError("La detección del protoboard quedó fuera de la imagen.")

    gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
    hsv = cv2.cvtColor(crop, cv2.COLOR_RGB2HSV)
    border = max(3, min(crop.shape[:2]) // 25)
    background = np.concatenate(
        [
            gray[:border, :].ravel(),
            gray[-border:, :].ravel(),
            gray[:, :border].ravel(),
            gray[:, -border:].ravel(),
        ]
    )
    threshold = max(145, int(np.median(background)) + 9)
    mask = ((gray >= threshold) & (hsv[:, :, 1] < 105)).astype(np.uint8) * 255

    close_size = max(7, (min(crop.shape[:2]) // 45) | 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (close_size, close_size))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel, iterations=2)
    min_area = crop.shape[0] * crop.shape[1] * 0.18
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    candidates = [contour for contour in contours if cv2.contourArea(contour) > min_area]
    if not candidates:
        # A board on a similarly colored surface can still have a visible outline.
        smoothed = cv2.GaussianBlur(gray, (3, 3), 0)
        edges = cv2.Canny(smoothed, 12, 24)
        edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, kernel)
        contours, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for contour in contours:
            if cv2.contourArea(contour) <= min_area:
                continue
            x, y, width, height = cv2.boundingRect(contour)
            if (
                abs(left + x - x1) <= pad_x / 2
                and abs(top + y - y1) <= pad_y / 2
                and abs(left + x + width - x2) <= pad_x / 2
                and abs(top + y + height - y2) <= pad_y / 2
            ):
                candidates.append(contour)
    if not candidates:
        # Cream plastic can stand out in color even when it is darker than the background.
        hue, saturation, value = cv2.split(hsv)
        cream = (
            (hue >= 18) & (hue <= 50) & (saturation >= 15)
            & (saturation < 105) & (value >= 145)
        ).astype(np.uint8) * 255
        cream = cv2.morphologyEx(cream, cv2.MORPH_OPEN, kernel)
        cream = cv2.morphologyEx(cream, cv2.MORPH_CLOSE, kernel, iterations=2)
        contours, _ = cv2.findContours(cream, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for contour in sorted(contours, key=cv2.contourArea, reverse=True):
            if cv2.contourArea(contour) <= min_area:
                break
            x, y, width, height = cv2.boundingRect(contour)
            if (
                abs(left + x - x1) > pad_x / 2
                or abs(top + y - y1) > pad_y / 2
                or abs(left + x + width - x2) > pad_x / 2
                or abs(top + y + height - y2) > pad_y / 2
            ):
                continue
            hull = cv2.convexHull(contour)
            polygon = cv2.approxPolyDP(hull, 0.035 * cv2.arcLength(hull, True), True)
            if len(polygon) == 4:
                return order_corners(polygon.reshape(4, 2) + [left, top])
        # A nearly frontal board can have visible rail marks even when its outline
        # blends into the background. Check for a long stripe at each end of the box.
        sat = hsv[:, :, 1]
        hue = hsv[:, :, 0]
        rail_ink = ((sat >= 50) & ((hue <= 10) | (hue >= 165) | ((hue >= 88) & (hue <= 130))))
        lines = cv2.HoughLinesP(
            rail_ink.astype(np.uint8), 1, np.pi / 360, max(1, int(box_width * 0.25)),
            minLineLength=int(box_width * 0.60), maxLineGap=int(box_width * 0.10),
        )
        if lines is not None:
            stripes = [
                (top + (ay + by) / 2, (by - ay) / (bx - ax))
                for ax, ay, bx, by in lines.reshape(-1, 4)
                if abs(bx - ax) >= box_width * 0.60
                and abs(by - ay) <= abs(bx - ax) * 0.06
            ]
            upper = [slope for y, slope in stripes if y1 <= y <= y1 + box_height * 0.25]
            lower = [slope for y, slope in stripes if y2 - box_height * 0.25 <= y <= y2]
            if upper and lower and abs(np.median(upper) - np.median(lower)) <= 0.025:
                tilt = float(np.median(upper + lower)) * box_width / 2
                return np.array([
                    [x1, y1 - tilt], [x2, y1 + tilt],
                    [x2, y2 + tilt], [x1, y2 - tilt],
                ], dtype=np.float32).clip([0, 0], [image_width - 1, image_height - 1]).astype(np.float32)
        raise ValueError(
            "No pude encontrar el borde claro del protoboard. "
            "Usa una foto donde se vean sus cuatro esquinas y contraste con el fondo."
        )

    contour = max(candidates, key=cv2.contourArea)
    perimeter = cv2.arcLength(contour, True)
    polygon = cv2.approxPolyDP(contour, 0.035 * perimeter, True)
    if len(polygon) != 4:
        rectangle = cv2.minAreaRect(contour)
        polygon = cv2.boxPoints(rectangle)
    polygon = polygon.reshape(-1, 2).astype(np.float32)
    polygon[:, 0] += left
    polygon[:, 1] += top
    return order_corners(polygon)


def box_keypoints(box: tuple[float, float, float, float]) -> dict[str, list[float]]:
    x1, y1, x2, y2 = box
    return {
        "P1": [x1, y1],
        "P2": [x2, y1],
        "P3": [x2, y2],
        "P4": [x1, y2],
        "centro": [(x1 + x2) / 2, (y1 + y2) / 2],
    }


def orient_board_corners(corners: np.ndarray, aspect_ratio: float) -> np.ndarray:
    across = np.linalg.norm(corners[1] - corners[0]) + np.linalg.norm(corners[2] - corners[3])
    down = np.linalg.norm(corners[3] - corners[0]) + np.linalg.norm(corners[2] - corners[1])
    if aspect_ratio > 1 and down > across * 1.1:
        # Rotate counterclockwise so the portrait board's top becomes its left.
        return np.roll(corners, -1, axis=0)
    return corners


def project_points(
    board_corners: np.ndarray,
    points: dict[str, list[float]],
    board_width: float,
    board_height: float,
) -> dict[str, dict[str, float]]:
    destination = np.array(
        [
            [-board_width / 2, -board_height / 2],
            [board_width / 2, -board_height / 2],
            [board_width / 2, board_height / 2],
            [-board_width / 2, board_height / 2],
        ],
        dtype=np.float32,
    )
    transform = cv2.getPerspectiveTransform(orient_board_corners(board_corners, board_width / board_height), destination)
    names = list(points)
    source_points = np.array([points[name] for name in names], dtype=np.float32).reshape(-1, 1, 2)
    mapped = cv2.perspectiveTransform(source_points, transform).reshape(-1, 2)
    return {
        name: {"x": round(float(point[0]), 2), "y": round(float(point[1]), 2)}
        for name, point in zip(names, mapped)
    }


def rectify_board(image_rgb: np.ndarray, corners: np.ndarray, aspect_ratio: float) -> tuple[Image.Image, np.ndarray]:
    width = 800
    height = round(min(1200, max(2, width / aspect_ratio)))
    destination = np.array([[0, 0], [width - 1, 0], [width - 1, height - 1], [0, height - 1]], dtype=np.float32)
    transform = cv2.getPerspectiveTransform(orient_board_corners(corners, aspect_ratio), destination)
    rectified = cv2.warpPerspective(image_rgb, transform, (width, height))
    return Image.fromarray(rectified), transform


def has_terminal_grid(image_rgb: np.ndarray, corners: np.ndarray, aspect_ratio: float) -> bool:
    rectified, _ = rectify_board(image_rgb, corners, aspect_ratio)
    value = np.asarray(rectified).max(axis=2)
    points = hole_centers(value, value.shape[1] * 0.03)
    height, width = value.shape
    # Require small dark holes distributed across both banks and both ends.
    for left, right in ((0.08, 0.5), (0.5, 0.92)):
        for top, bottom in ((0.17, 0.47), (0.53, 0.83)):
            region = points[(points[:, 0] >= left * width) & (points[:, 0] < right * width)
                            & (points[:, 1] >= top * height) & (points[:, 1] < bottom * height)]
            if len(region) < 18:
                return False
    return True


def has_pcb_surface(crop: np.ndarray, coverage: float) -> bool:
    if crop.size == 0:
        return False
    scaled = cv2.resize(crop, (96, 96), interpolation=cv2.INTER_AREA)
    hsv = cv2.cvtColor(scaled, cv2.COLOR_RGB2HSV)
    pcb = cv2.inRange(hsv, (48, 85, 38), (135, 255, 255))
    pcb = cv2.morphologyEx(pcb, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    _, _, regions, _ = cv2.connectedComponentsWithStats(pcb)
    return bool(np.any(regions[1:, cv2.CC_STAT_AREA] >= pcb.size * coverage))


def is_arduino_detection(
    item: Detection, image_rgb: np.ndarray, board_corners: np.ndarray | None, aspect_ratio: float,
) -> bool:
    if item.label != ARDUINO_LABEL or item.score < ARDUINO_MIN_SCORE:
        return False
    x1, y1, x2, y2 = item.box
    short, long = sorted((x2 - x1, y2 - y1))
    if short < min(image_rgb.shape[:2]) * 0.15 or long > short * 2.6:
        return False
    bounds = np.float32([[x1, y1], [x2, y1], [x2, y2], [x1, y2]])
    if board_corners is not None:
        intersection, _ = cv2.intersectConvexConvex(bounds, board_corners)
        if intersection > (x2 - x1) * (y2 - y1) * 0.25:
            return False
    left, top = max(0, round(x1)), max(0, round(y1))
    right, bottom = min(image_rgb.shape[1], round(x2)), min(image_rgb.shape[0], round(y2))
    crop = image_rgb[top:bottom, left:right]
    # A label alone is insufficient. Look for a continuous patch of PCB
    # solder mask, excluding the thin blue rail marks printed on protoboards.
    if not has_pcb_surface(crop, 0.10):
        return False
    # Grounding DINO may name a protoboard Arduino even at a high score.
    return not has_terminal_grid(image_rgb, bounds, aspect_ratio)


def refine_wide_board_with_rails(
    image_rgb: np.ndarray, corners: np.ndarray, aspect_ratio: float,
) -> np.ndarray | None:
    rectified, transform = rectify_board(image_rgb, corners, aspect_ratio)
    hue, saturation, value = cv2.split(cv2.cvtColor(np.asarray(rectified), cv2.COLOR_RGB2HSV))
    height, width = hue.shape
    red = (saturation >= 65) & (value >= 100) & ((hue <= 12) | (hue >= 165))
    blue = (saturation >= 60) & (value >= 90) & (hue >= 85) & (hue <= 132)
    edges = []
    for mask, upper in ((red, True), (blue, False)):
        region = mask.copy()
        if upper:
            region[height // 4:] = False
        else:
            region[:height * 3 // 4] = False
        lines = cv2.HoughLinesP(region.astype(np.uint8), 1, np.pi / 360, width // 6,
                                minLineLength=width // 2, maxLineGap=width // 10)
        if lines is None or not lines.size:
            return None
        x1, y1, x2, y2 = map(int, max(lines.reshape(-1, 4), key=lambda line: abs(line[2] - line[0])))
        if abs(x2 - x1) < width // 2 or abs(y2 - y1) > abs(x2 - x1) * 0.2:
            return None
        slope = (y2 - y1) / (x2 - x1)
        margin = height * (-0.02 if upper else 0.025)
        edges.append([y1 + slope * (x - x1) + margin for x in (0, width - 1)])
    top, bottom = edges
    if min(b - t for t, b in zip(top, bottom)) < height * 0.62:
        return None
    mapped = np.float32([[0, top[0]], [width - 1, top[1]], [width - 1, bottom[1]], [0, bottom[0]]])
    candidate = order_corners(cv2.perspectiveTransform(mapped[None, :, :], np.linalg.inv(transform))[0])
    corrected, _ = rectify_board(image_rgb, candidate, aspect_ratio)
    if wide_terminal_grid(np.asarray(corrected).max(axis=2)) is not None:
        return candidate
    return None


def recover_board_from_detection(
    image_rgb: np.ndarray, detection: Detection, aspect_ratio: float,
) -> np.ndarray | None:
    x1, y1, x2, y2 = detection.box
    bounds = np.array([[x1, y1], [x2, y1], [x2, y2], [x1, y2]], dtype=np.float32)
    try:
        corners = detect_board_corners(image_rgb, detection.box)
    except ValueError:
        corners = None
    fallback = None
    for candidate in (corners, bounds):
        if candidate is not None and has_terminal_grid(image_rgb, candidate, aspect_ratio):
            # The detected outline can include a light patch of background.
            # Keep the rail fit near the detector's region on the long axis.
            axis = int(y2 - y1 > x2 - x1)
            rail_corners = candidate.copy()
            rail_corners[:, axis] = np.clip(rail_corners[:, axis], bounds[0, axis], bounds[2, axis])
            refined = refine_wide_board_with_rails(image_rgb, rail_corners, aspect_ratio)
            if refined is not None:
                return refined
            if fallback is None:
                fallback = candidate
    return fallback


def find_board_by_contours(image_rgb: np.ndarray, aspect_ratio: float) -> np.ndarray | None:
    gray = cv2.cvtColor(image_rgb, cv2.COLOR_RGB2GRAY)
    height, width = gray.shape
    background = np.median(np.concatenate((gray[:, 0], gray[:, -1], gray[0], gray[-1])))
    size = max(3, (min(height, width) // 55) | 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))
    saturation = cv2.cvtColor(image_rgb, cv2.COLOR_RGB2HSV)[:, :, 1]
    masks = [(gray >= level) & (saturation < 100) for level in (150, 185, 215)]
    if background >= 190:
        masks.insert(0, gray <= background - 12)
    contours = []
    for mask in masks:
        foreground = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_CLOSE, kernel)
        foreground = cv2.morphologyEx(foreground, cv2.MORPH_OPEN, kernel)
        outlines, _ = cv2.findContours(foreground, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        contours.extend(outlines)
    for contour in sorted(contours, key=cv2.contourArea, reverse=True):
        area = cv2.contourArea(contour)
        if area < height * width * 0.04:
            break
        if area >= height * width * 0.90:
            continue
        rectangle = cv2.minAreaRect(contour)
        short, long = sorted(rectangle[1])
        if short == 0 or not 1.25 <= long / short <= 3.8 or area < 0.65 * short * long:
            continue
        hull = cv2.convexHull(contour)
        polygon = cv2.approxPolyDP(hull, 0.025 * cv2.arcLength(hull, True), True)
        corners = order_corners(polygon.reshape(4, 2) if len(polygon) == 4 else cv2.boxPoints(rectangle))
        rectified, _ = rectify_board(image_rgb, corners, aspect_ratio)
        hue, saturation, value = cv2.split(cv2.cvtColor(np.asarray(rectified), cv2.COLOR_RGB2HSV))
        board_height, board_width = hue.shape
        colored = (saturation >= 45) & ((hue < 11) | (hue >= 165) | ((hue >= 84) & (hue < 137)))
        # Require rail markings on both sides and a dense array of small dark holes.
        rail_kernel = np.ones((1, board_width // 8), np.uint8)
        rail_regions = (colored[:board_height // 4], colored[-board_height // 4:])
        if not all(cv2.morphologyEx(region.astype(np.uint8), cv2.MORPH_OPEN, rail_kernel).any()
                   for region in rail_regions):
            continue
        if len(hole_centers(value, board_width * 0.03)) >= 80:
            return corners
    return None


def transform_detection(item: Detection, transform: np.ndarray) -> Detection:
    points = np.array(list(box_keypoints(item.box).values()), dtype=np.float32).reshape(-1, 1, 2)
    projected = cv2.perspectiveTransform(points, transform).reshape(-1, 2)
    center = projected[-1]
    # Keep the projected center as the placement anchor during duplicate filtering.
    half_size = np.ptp(projected[:4], axis=0) / 2
    return Detection(item.label, item.score, (*map(float, center - half_size), *map(float, center + half_size)))


def intersection_over_union(
    first: tuple[float, float, float, float],
    second: tuple[float, float, float, float],
) -> float:
    left = max(first[0], second[0])
    top = max(first[1], second[1])
    right = min(first[2], second[2])
    bottom = min(first[3], second[3])
    intersection = max(0.0, right - left) * max(0.0, bottom - top)
    area_first = max(0.0, first[2] - first[0]) * max(0.0, first[3] - first[1])
    area_second = max(0.0, second[2] - second[0]) * max(0.0, second[3] - second[1])
    union = area_first + area_second - intersection
    return intersection / union if union else 0.0


def remove_duplicate_boxes(detections: list[Detection], overlap: float = 0.5) -> list[Detection]:
    kept: list[Detection] = []
    for candidate in sorted(detections, key=lambda item: item.score, reverse=True):
        if all(
            (candidate.label == BOARD_LABEL) != (item.label == BOARD_LABEL)
            or intersection_over_union(candidate.box, item.box) <= overlap
            for item in kept
        ):
            kept.append(candidate)
    return sorted(kept, key=lambda item: (item.box[1], item.box[0]))


def exclude_wires(detections: list[Detection], wires: list[Detection]) -> list[Detection]:
    return [
        item for item in detections
        if item.label == BOARD_LABEL or not any(
            wire.score >= item.score and intersection_over_union(item.box, wire.box) > 0.4
            for wire in wires
        )
    ]


def is_resistor_group(candidate: Detection, resistors: list[Detection]) -> bool:
    x1, y1, x2, y2 = candidate.box
    children = [
        item for item in resistors
        if x1 <= item.box[0] < item.box[2] <= x2
        and y1 <= item.box[1] < item.box[3] <= y2
        and intersection_over_union(candidate.box, item.box) < 0.5
    ]
    return any(
        intersection_over_union(first.box, second.box) < 0.15
        for index, first in enumerate(children)
        for second in children[index + 1:]
    )


def has_resistor_body(hsv: np.ndarray, box: tuple[float, float, float, float]) -> bool:
    height, width = hsv.shape[:2]
    x1, y1, x2, y2 = map(round, box)
    region = hsv[max(0, y1):min(height, y2), max(0, x1):min(width, x2)]
    if not region.size:
        return False
    # Weak detections of banded resistors need visible body color.
    body = cv2.inRange(region, (7, 55, 100), (36, 240, 255))
    return cv2.countNonZero(body) >= body.size * 0.2


def load_detector() -> tuple[Any, Any, torch.device]:
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    processor = AutoProcessor.from_pretrained(MODEL_ID, cache_dir=MODEL_DIR)
    model = AutoModelForZeroShotObjectDetection.from_pretrained(MODEL_ID, cache_dir=MODEL_DIR)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model.to(device)
    model.eval()
    return processor, model, device


def detect_objects(
    image: Image.Image,
    processor: Any,
    model: Any,
    device: torch.device,
    threshold: float,
    *,
    detail: bool = False,
    arduino_only: bool = False,
    board_only: bool = False,
) -> list[Detection]:
    options = {"size": {"shortest_edge": 480, "longest_edge": 800}} if detail else {}
    if arduino_only:
        prompts = ["Arduino Uno"]
    elif board_only:
        prompts = ["solderless breadboard"]
    else:
        prompts = DETAIL_PROMPTS if detail else PROMPTS
    inputs = processor(
        images=image, text=[prompts], return_tensors="pt", **options,
    ).to(device)
    with torch.inference_mode():
        outputs = model(**inputs)

    post_process = processor.post_process_grounded_object_detection
    import inspect

    parameters = inspect.signature(post_process).parameters
    threshold_name = "threshold" if "threshold" in parameters else "box_threshold"
    resistor_threshold = max(0.01, threshold - (0.09 if detail else 0.07))
    results = post_process(
        outputs,
        inputs.input_ids,
        **{
            threshold_name: resistor_threshold,
            "text_threshold": max(0.01, threshold - (0.07 if detail else 0.09)),
            "target_sizes": [image.size[::-1]],
        },
    )[0]

    detections: list[Detection] = []
    wires: list[Detection] = []
    hsv = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2HSV)
    labels = results["text_labels"] if "text_labels" in results else results["labels"]
    for box, score, label in zip(results["boxes"], results["scores"], labels):
        coordinates = tuple(float(value) for value in box.tolist())
        if coordinates[2] - coordinates[0] < 4 or coordinates[3] - coordinates[1] < 4:
            continue
        class_name = canonical_label(str(label))
        if class_name == "wire":
            wires.append(Detection(class_name, float(score), coordinates))
            continue
        if detail:
            class_name = detail_label(str(label), hsv, coordinates, float(score), threshold)
        if class_name is None:
            continue
        candidate = Detection(class_name, float(score), coordinates)
        if class_name == ARDUINO_LABEL and candidate.score < max(threshold, ARDUINO_MIN_SCORE):
            continue
        if not detail and class_name == "switch" and detail_label(
            str(label), hsv, coordinates, candidate.score, threshold,
        ) is None:
            continue
        if detail:
            detections.append(candidate)
        elif candidate.score >= threshold or (
            class_name == "resistor" and has_resistor_body(hsv, candidate.box)
        ):
            detections.append(candidate)

    detections = exclude_wires(detections, wires)
    if detail:
        return detections + wires

    resistors = [item for item in detections if item.label == "resistor"]
    detections = [item for item in detections if item.label != "resistor" or not is_resistor_group(item, resistors)]
    return remove_duplicate_boxes(detections) + wires


def detect_external_arduinos(
    image: Image.Image, corners: np.ndarray, processor: Any, model: Any,
    device: torch.device, threshold: float,
) -> list[Detection]:
    left, top = np.floor(corners.min(axis=0)).astype(int)
    right, bottom = np.ceil(corners.max(axis=0)).astype(int)
    # Search around the calibrated board, where a connected controller can
    # occupy much more of a crop than it does of the full image.
    pad_x = round((right - left) * 0.2)
    pad_y = round((bottom - top) * 0.15)
    x1, x2 = max(0, left - pad_x), min(image.width, right + pad_x)
    y1, y2 = max(0, top - pad_y), min(image.height, bottom + pad_y)
    regions = [(0, y1, left, y2), (right, y1, image.width, y2),
               (x1, 0, x2, top), (x1, bottom, x2, image.height)]
    found = []
    for x, y, end_x, end_y in regions:
        if min(end_x - x, end_y - y) < min(image.size) * 0.19:
            continue
        crop = image.crop((int(x), int(y), int(end_x), int(end_y)))
        if not has_pcb_surface(np.asarray(crop), 0.035):
            continue
        for item in detect_objects(crop, processor, model, device, threshold, arduino_only=True):
            if item.label == ARDUINO_LABEL and item.score >= max(threshold, ARDUINO_MIN_SCORE):
                x1, y1, x2, y2 = item.box
                found.append(Detection(item.label, item.score, (x1 + x, y1 + y, x2 + x, y2 + y)))
    return remove_duplicate_boxes(found)


def detail_label(
    label: str,
    hsv: np.ndarray,
    box: tuple[float, float, float, float],
    score: float,
    threshold: float,
) -> str | None:
    label = label.lower()
    class_name = canonical_label(label)
    if class_name == "wire":
        return None
    height, width = hsv.shape[:2]
    x1, y1, x2, y2 = map(round, box)
    w, h = x2 - x1, y2 - y1
    if (
        min(w, h) < max(8, height * 0.036)
        or max(w, h) / min(w, h) > 4
        or x1 < 3 or y1 < 3 or x2 > width - 3 or y2 > height - 3
    ):
        return None
    core = hsv[y1 + h // 4:y2 - h // 4, x1 + w // 4:x2 - w // 4]
    hue, saturation, value = cv2.split(core)
    dark = np.mean(value < 95)
    vivid = np.mean(saturation > 150)
    median_hue = np.median(hue)
    elongated = max(w, h) / min(w, h)
    # A chip or switch can occupy much of a detail crop.
    if class_name == "integrated circuit" and score >= threshold and dark > 0.35:
        return class_name
    if class_name == "switch" and score >= max(threshold, 0.35) and vivid > 0.4:
        return class_name
    if w * h > width * height * 0.09:
        return None
    if (
        elongated >= 1.65
        and dark >= 0.06
        and 7 <= median_hue <= 36
        and 80 <= np.median(saturation) < 235
        and has_resistor_body(hsv, box)
    ):
        return "resistor"
    if score < threshold or elongated > 2.6:
        return None
    if h >= w and vivid > 0.4 and ("capacitor" in label or "push button" in label):
        # Disc capacitors show their colored body above the exposed leads.
        upper = hsv[y1 + h // 10:y1 + h // 2, x1 + w // 4:x2 - w // 4]
        if 6 <= np.median(upper[:, :, 0]) <= 23 and np.mean(upper[:, :, 1] > 150) > 0.8:
            return "capacitor"
    if "bulb" in label and score >= 0.25 and vivid > 0.65 and dark < 0.2:
        return "led"
    if "potentiometer" in label and vivid > 0.25 and min(w, h) >= height * 0.08:
        return "potentiometer"
    if "capacitor" in label and (dark > 0.2 or (vivid > 0.65 and 6 <= median_hue <= 30)):
        return "capacitor"
    if "diode" in label and dark > 0.35 and w > h * 1.45:
        return "diode"
    if "transistor" in label and dark > 0.25 and h <= 2.1 * w:
        return "transistor"
    if "push button" in label and dark > 0.25:
        return "push button"
    return None


def detail_detections(
    image: Image.Image,
    board: Detection,
    processor: Any,
    model: Any,
    device: torch.device,
    threshold: float,
) -> list[Detection]:
    x1, y1, x2, y2 = board.box
    width, height = x2 - x1, y2 - y1
    found: list[Detection] = []
    for dx in (0, 0.42):
        for dy in (0, 0.42):
            left = max(0, round(x1 + width * dx))
            top = max(0, round(y1 + height * dy))
            right = min(image.width, round(x1 + width * (dx + 0.58)))
            bottom = min(image.height, round(y1 + height * (dy + 0.58)))
            if right <= left or bottom <= top:
                continue
            crop = image.crop((left, top, right, bottom))
            for item in detect_objects(crop, processor, model, device, threshold, detail=True):
                x, y, r, b = item.box
                found.append(Detection(item.label, item.score, (x + left, y + top, r + left, b + top)))
    return found


def merge_detail_detections(
    original: list[Detection], details: list[Detection], prefer_details: bool = False,
) -> list[Detection]:
    wires = [item for item in original + details if item.label == "wire"]
    original = exclude_wires([item for item in original if item.label != "wire"], wires)
    details = exclude_wires([item for item in details if item.label != "wire"], wires)
    resistors = [item for item in original + details if item.label == "resistor"]
    candidates = sorted(details, key=lambda item: item.score, reverse=True)
    if prefer_details:
        merged = []
        candidates += sorted(original, key=lambda item: item.score, reverse=True)
    else:
        merged = [item for item in original if item.label != "resistor" or not is_resistor_group(item, resistors)]
    for candidate in candidates:
        if candidate.label == "resistor" and is_resistor_group(candidate, resistors):
            continue
        cx, cy = box_keypoints(candidate.box)["centro"]
        if any(
            intersection_over_union(item.box, candidate.box) > (
                0.5 if item.label == candidate.label == "resistor" else 0.25
            )
            or (
                not (item.label == candidate.label == "resistor")
                and item.box[0] <= cx <= item.box[2] and item.box[1] <= cy <= item.box[3]
            )
            for item in merged
        ):
            continue
        merged.append(candidate)
    return sorted(merged, key=lambda item: (item.box[1], item.box[0]))


def is_board_sized(item: Detection, corners: np.ndarray) -> bool:
    x1, y1, x2, y2 = item.box
    box_area = (x2 - x1) * (y2 - y1)
    return box_area >= cv2.contourArea(corners) * 0.5


def is_rail_sized_resistor(item: Detection, width: int, height: int) -> bool:
    x1, y1, x2, y2 = item.box
    return item.label == "resistor" and (x2 - x1 > width / 2 or y2 - y1 > height / 2)


def detect_pin_headers(image: Image.Image) -> list[Detection]:
    hsv = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2HSV)
    dark = cv2.inRange(hsv[:, :, 2], 0, 99)
    dark = cv2.morphologyEx(dark, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    _, _, bodies, _ = cv2.connectedComponentsWithStats(dark)
    headers = []
    for x, y, width, height, area in bodies[1:]:
        short, long = sorted((width, height))
        if short < 9 or long < short * 3 or area < width * height * 0.5:
            continue
        region = hsv[y:y + height, x:x + width]
        if height > width:
            region = region.transpose(1, 0, 2)
        metal = cv2.inRange(region, (10, 35, 155), (48, 255, 255))
        _, _, spots, centers = cv2.connectedComponentsWithStats(metal)
        contacts = np.array(sorted(
            tuple(center)
            for (left, top, w, h, size), center in zip(spots[1:], centers[1:])
            if size >= 5 and left > 0 and top > 0 and left + w < long and top + h < short
        ))
        if len(contacts) < 4 or np.ptp(contacts[:, 1]) > short * 0.18:
            continue
        spacing = np.diff(contacts[:, 0])
        pitch = float(np.median(spacing))
        if (
            short * 0.6 <= pitch <= short * 1.8
            and np.all(np.abs(spacing - pitch) <= pitch * 0.2)
            and np.ptp(contacts[:, 0]) >= long * 0.65
        ):
            headers.append(Detection("pin header", 1.0, (float(x), float(y), float(x + width), float(y + height))))
    return headers


def detect_dip_packages(image: Image.Image, pitch: float) -> list[Detection]:
    value = np.asarray(image).max(axis=2)
    height, width = value.shape
    # The long body of a DIP straddles the central channel. Opening removes
    # isolated holes and narrow wires before measuring the body's silhouette.
    kernel = np.ones((max(3, round(pitch * 0.8)), max(3, round(pitch * 1.4))), np.uint8)
    dark = cv2.morphologyEx((value < 88).astype(np.uint8), cv2.MORPH_OPEN, kernel)
    dark = cv2.morphologyEx(dark, cv2.MORPH_CLOSE, np.ones((1, round(pitch * 2) | 1), np.uint8))
    _, _, bodies, _ = cv2.connectedComponentsWithStats(dark)
    return [
        Detection("integrated circuit", 1.0, (float(x), float(y), float(x + w), float(y + h)))
        for x, y, w, h, area in bodies[1:]
        if w >= pitch * 6 and w <= width * 0.46
        and 2.8 * h <= w <= 10 * h and h >= pitch * 0.8
        and height * 0.36 <= y + h / 2 <= height * 0.64
        and area >= w * h * 0.66
    ]


def trace_wire(mask: np.ndarray) -> list[tuple[int, int]]:
    pixels = {tuple(point) for point in np.argwhere(mask)}

    def farthest(start: tuple[int, int]) -> tuple[tuple[int, int], dict]:
        frontier = deque([start])
        parents = {start: None}
        while frontier:
            point = frontier.popleft()
            y, x = point
            for dy, dx in ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)):
                neighbor = (y + dy, x + dx)
                if neighbor in pixels and neighbor not in parents:
                    parents[neighbor] = point
                    frontier.append(neighbor)
        return point, parents

    start, _ = farthest(min(pixels))
    end, parents = farthest(start)
    path = [end]
    while path[-1] != start:
        path.append(parents[path[-1]])
    return path


def separate_touching_wires(
    mask: np.ndarray, pitch: float, saturation: np.ndarray | None = None,
) -> list[list[tuple[int, int]]]:
    # Read the cross-sections along the longer axis. Two visible strands must
    # have sustained support before a thick region is treated as two jumpers.
    vertical = mask.shape[0] > mask.shape[1]
    slices = mask if vertical else mask.T
    runs = []
    strength = None if saturation is None else (saturation if vertical else saturation.T)
    for index, section in enumerate(slices):
        pixels = np.flatnonzero(section)
        spans = [
            (float(run.mean()), len(run))
            for run in np.split(pixels, np.flatnonzero(np.diff(pixels) > 1) + 1)
            if len(run) >= 4
        ]
        if strength is not None and len(spans) == 1 and len(pixels) >= pitch * 1.35:
            # Adjacent red sleeves can touch in the binary mask while the
            # original saturation still has two ridges with a seam between them.
            profile = np.convolve(strength[index].astype(float), np.ones(5) / 5, mode="same")
            low, high = pixels[[0, -1]]
            seams = []
            for cut in range(low + round(pitch * 0.40), high - round(pitch * 0.40) + 1):
                left, right = profile[low:cut], profile[cut + 1:high + 1]
                prominence = min(left.max(), right.max()) - profile[cut]
                if prominence >= 12:
                    seams.append((prominence, cut))
            if seams:
                _, cut = max(seams)
                left, right = pixels[pixels < cut], pixels[pixels > cut]
                spans = [(float(left.mean()), len(left)), (float(right.mean()), len(right))]
        runs.append(spans)
    supported = [index for index, spans in enumerate(runs) if len(spans) == 2]
    if len(supported) < pitch * 0.6:
        return []
    width = float(np.median([size for index in supported for _, size in runs[index]]))
    if not 4 <= width <= pitch * (0.95 if strength is not None else 0.8):
        return []
    first, last = supported[0], supported[-1]
    crossing = len(runs)
    for left, right in zip(supported, supported[1:]):
        if right - left < pitch * 0.7:
            continue
        narrow = [(runs[i][0][1], i) for i in range(left + 1, right) if len(runs[i]) == 1]
        before = [i for i in supported if left - pitch <= i <= left]
        after = [i for i in supported if right <= i <= right + pitch]
        if not narrow or min(narrow)[0] >= width * 1.35 or min(len(before), len(after)) < pitch * 0.5:
            continue
        # A narrow contact also occurs when parallel jumpers touch. Swap
        # tracks only if their observed directions support a crossing.
        def track_fit(indices, track):
            return np.polyfit(indices, [runs[i][track][0] for i in indices], 1)
        upper_before, lower_before = (track_fit(before, track) for track in (0, 1))
        upper_after, lower_after = (track_fit(after, track) for track in (0, 1))
        keep = abs(upper_before[0] - upper_after[0]) + abs(lower_before[0] - lower_after[0])
        swap = abs(upper_before[0] - lower_after[0]) + abs(lower_before[0] - upper_after[0])
        converging = upper_before[0] > 0.18 and lower_before[0] < -0.18
        diverging = upper_after[0] < -0.18 and lower_after[0] > 0.18
        if converging and diverging and swap + 0.2 < keep:
            crossing = min(narrow)[1]
            break

    tracks: list[dict[int, float]] = [{}, {}]
    for index in range(first, last + 1):
        spans = runs[index]
        if len(spans) == 2:
            a, b = (span[0] for span in spans)
        elif len(spans) == 1:
            center, size = spans[0]
            delta = max(0, size - width) / 2
            a, b = center - delta, center + delta
        else:
            continue
        if index > crossing:
            a, b = b, a
        tracks[0][index], tracks[1][index] = a, b

    for edge, direction in ((first, -1), (last, 1)):
        order = sorted(range(2), key=lambda track: tracks[track][edge])
        previous = [tracks[track][edge] for track in order]
        for index in range(edge + direction, -1 if direction < 0 else len(runs), direction):
            if len(runs[index]) != 1:
                break
            center, size = runs[index][0]
            if size >= width * 1.45:
                delta = (size - width) / 2
                previous = [center - delta, center + delta]
                for track, point in zip(order, previous):
                    tracks[track][index] = point
            else:
                nearest = min(range(2), key=lambda track: abs(previous[track] - center))
                previous[nearest] = center
                tracks[order[nearest]][index] = center

    paths = [
        [(index, round(center)) if vertical else (round(center), index) for index, center in sorted(track.items())]
        for track in tracks
    ]
    return paths if all(len(path) >= pitch for path in paths) else []


def hole_centers(value: np.ndarray, pitch: float) -> np.ndarray:
    _, _, shapes, centers = cv2.connectedComponentsWithStats((value < 120).astype(np.uint8))
    small = (
        (shapes[1:, 2] >= 3) & (shapes[1:, 3] >= 3)
        & (shapes[1:, 2] <= pitch * 0.65) & (shapes[1:, 3] <= pitch * 0.65)
    )
    return centers[1:][small]


def wide_terminal_grid(value: np.ndarray) -> tuple[np.ndarray, float] | None:
    height, width = value.shape
    points = hole_centers(value, width * 0.03)
    # Look for repeated rows of real holes, independently of the 30-column
    # calibration used to locate cable ends.
    best = None
    best_support = 0
    for slope in (0, -0.01, 0.01, -0.02, 0.02, -0.03, 0.03):
        straight_y = points[:, 1] - slope * (points[:, 0] - width / 2)
        rows = []
        for y in range(round(height * 0.23), round(height * 0.78)):
            xs = np.sort(points[np.abs(straight_y - y) <= 2, 0])
            if len(xs) <= 30 or xs[-1] - xs[0] < width * 0.55:
                continue
            steps = np.diff(xs)
            if np.count_nonzero((steps >= width * 0.01) & (steps <= width * 0.027)) < 24:
                continue
            if rows and y - rows[-1][0] < height * 0.025:
                if len(xs) > len(rows[-1][1]):
                    rows[-1] = (y, xs)
                continue
            rows.append((y, xs))
        if len(rows) < 2:
            continue
        pairs = np.concatenate([np.column_stack(((xs[1:] + xs[:-1]) / 2, np.diff(xs))) for _, xs in rows])
        near = pairs[(pairs[:, 1] >= width * 0.01) & (pairs[:, 1] <= width * 0.027)]
        pitch = float(np.median(near[:, 1]))
        near = near[np.abs(near[:, 1] - pitch) < pitch * 0.25]
        rate, base = np.polyfit(near[:, 0], near[:, 1], 1)
        origin = min(xs[0] for _, xs in rows)
        all_x = np.concatenate([xs for _, xs in rows])
        column_estimate = (all_x - origin) / (base + rate * (all_x + origin) / 2)
        indices = np.rint(column_estimate).astype(int)
        aligned = np.abs(column_estimate - indices) < 0.35
        columns, count = np.unique(indices[aligned], return_counts=True)
        columns = columns[count >= 2]
        support = int(aligned.sum())
        if len(columns) < 31 or support <= best_support:
            continue
        coefficients = np.polyfit(indices[aligned], all_x[aligned], 2)
        centers = np.polyval(coefficients, np.arange(columns[0], columns[-1] + 1))
        # A center within half a pitch of a cropped edge is not a complete column.
        centers = centers[(centers >= pitch / 2) & (centers <= width - 1 - pitch / 2)]
        if len(centers) <= 30:
            continue
        best = (centers, float(slope))
        best_support = support
    return best


def wide_rail_bridges(rgb: np.ndarray, columns: np.ndarray, padding: int = 0) -> list[dict[str, Any]]:
    hue, saturation, value = cv2.split(cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV))
    height = hue.shape[0] - 2 * padding
    pitch = float(np.median(np.diff(columns)))
    visible = (saturation >= 65) & (value >= 70)
    masks = {
        "+": visible & ((hue <= 12) | (hue >= 165)),
        "-": visible & (hue >= 85) & (hue <= 137),
    }
    cut = len(columns) // 2
    center = (columns[(len(columns) - 1) // 2] + columns[cut]) / 2
    left = round(center - 2.5 * pitch)
    right = round(center + 2.5 * pitch)
    before, after = center - pitch / 2 - left, center + pitch / 2 - left
    bridges = []
    for side, band in (("top", slice(0, padding + round(height * 0.27))), ("bottom", slice(padding + round(height * 0.77), None))):
        for sign, mask in masks.items():
            region = mask[band, left:right].astype(np.uint8)
            lines = cv2.HoughLinesP(
                region, 1, np.pi / 180, round(1.5 * pitch),
                minLineLength=round(2 * pitch), maxLineGap=round(pitch * 0.3),
            )
            if lines is not None and any(
                min(x1, x2) <= before and max(x1, x2) >= after
                and abs(y2 - y1) <= max(2, abs(x2 - x1) * 0.12)
                for x1, y1, x2, y2 in lines.reshape(-1, 4)
            ):
                bridges.append({"afterColumn": cut, "rail": side + sign})
    return bridges


def wide_board_holes(
    value: np.ndarray, grid: tuple[np.ndarray, float], rails: dict[str, np.ndarray] | None = None,
) -> dict[str, np.ndarray]:
    columns, slope = grid
    pitch = float(np.median(np.diff(columns)))
    height, width = value.shape
    points = hole_centers(value, width * 0.03)
    index = np.abs(points[:, 0, None] - columns).argmin(axis=1)
    valid = np.abs(points[:, 0] - columns[index]) < pitch * 0.35
    points = points[valid]
    flat_y = points[:, 1] - slope * (points[:, 0] - width / 2)
    holes = {}
    rail_levels = {}
    if rails:
        for side in ("top", "bottom"):
            levels = [y - slope * (x - width / 2) for name, (x, y) in rails.items() if name.startswith(side)]
            if levels:
                rail_levels[side] = (max(levels) if side == "top" else min(levels)) / height
    top = rail_levels.get("top", 0.21 - pitch / height) + pitch / height
    bottom = rail_levels.get("bottom", 0.79 + pitch / height) - pitch / height
    middle = (top + bottom) / 2 if len(rail_levels) == 2 else 0.5
    for names, lower, upper in (("abcde", top, middle), ("fghij", middle, bottom)):
        counts = np.bincount(np.rint(flat_y).astype(int).clip(0, height - 1), minlength=height)
        scores = np.convolve(counts, np.ones(7), mode="same")
        scores[:round(height * lower)] = scores[round(height * upper):] = 0
        rows = []
        for _ in names:
            row = int(scores.argmax())
            if scores[row] < 8:
                break
            rows.append(row)
            radius = round(height * 0.025)
            scores[max(0, row - radius):row + radius + 1] = 0
        if len(rows) != len(names):
            continue
        for name, row in zip(names, sorted(rows)):
            level = float(np.median(flat_y[np.abs(flat_y - row) <= 4]))
            for column, x in enumerate(columns, 1):
                holes[f"{name}{column}"] = np.array([x, level + slope * (x - width / 2)])
    return holes


def calibrate_wide_rail_holes(hsv: np.ndarray, grid: tuple[np.ndarray, float]) -> dict[str, np.ndarray]:
    columns, slope = grid
    hue, saturation, value = cv2.split(hsv)
    height, width = value.shape
    pitch = float(np.median(np.diff(columns)))
    nodes = hole_centers(value, width * 0.03)
    levels = nodes[:, 1] - slope * (nodes[:, 0] - width / 2)
    colored = saturation >= 65
    ink = {
        "+": colored & ((hue <= 12) | (hue >= 165)),
        "-": colored & ((hue >= 85) & (hue <= 137)),
    }
    holes = {}
    for side, start, end in (("top", 0, round(height * 0.4)), ("bottom", round(height * 0.7), height)):
        stripes = {}
        for sign, mask in ink.items():
            lines = cv2.HoughLinesP(mask[start:end].astype(np.uint8), 1, np.pi / 360, width // 8,
                                    minLineLength=width // 4, maxLineGap=width // 12)
            if lines is None:
                continue
            horizontal = [(abs(bx - ax), (ax + bx) / 2, start + (ay + by) / 2)
                          for ax, ay, bx, by in lines.reshape(-1, 4)
                          if abs(by - ay) <= abs(bx - ax) * 0.08]
            if horizontal:
                length, sx, sy = max(horizontal)
                stripes[sign] = (length, sy - slope * (sx - width / 2))
        if not stripes:
            continue
        stripe_levels = [level for _, level in stripes.values()]
        if len(stripes) == 2:
            start = max(start, round(min(stripe_levels) - height * 0.018))
            end = min(end, round(max(stripe_levels) + height * 0.018))
        else:
            stripe_level = stripe_levels[0]
            radius = round(height * 0.095)
            before = (max(start, round(stripe_level) - radius), round(stripe_level) - 3)
            after = (round(stripe_level) + 3, min(end, round(stripe_level) + radius))
            strongest = []
            for lower, upper in (before, after):
                row_levels = levels[(levels >= lower) & (levels < upper)]
                if len(row_levels) >= 16 and np.ptp(row_levels) >= pitch:
                    strongest.append((len(row_levels), lower, upper))
            if not strongest:
                continue
            _, start, end = max(strongest)
        rows = []
        counts = np.bincount(np.rint(levels).astype(int).clip(0, height - 1), minlength=height)
        support = np.convolve(counts, np.ones(7), mode="same")
        support[:start] = support[end:] = 0
        for _ in range(2):
            level = int(support.argmax())
            nearby = nodes[np.abs(levels - level) <= 4]
            if len(nearby) < 8 or np.ptp(nearby[:, 0]) < width * 0.35:
                break
            row_slope, intercept = np.polyfit(nearby[:, 0], nearby[:, 1], 1)
            rows.append((row_slope, intercept, nearby))
            radius = round(pitch * 0.82)
            support[max(0, level - radius):level + radius + 1] = 0
        if len(rows) != 2:
            continue
        primary = max(stripes, key=stripes.get)
        _, stripe_level = stripes[primary]
        closest = min(range(2), key=lambda i: abs(stripe_level - (rows[i][0] * width / 2 + rows[i][1])))
        for sign, index in ((primary, closest), ("-" if primary == "+" else "+", 1 - closest)):
            row_slope, intercept, nearby = rows[index]
            nearest = np.abs(nearby[:, 0, None] - columns).argmin(axis=1)
            offset = np.median(nearby[:, 0] - columns[nearest])
            for column, x in enumerate(columns + offset, 1):
                holes[f"{side}{sign}{column}"] = np.array([x, row_slope * x + intercept])
    return holes


def calibrate_rail_holes(hsv: np.ndarray) -> dict[str, np.ndarray]:
    hue, saturation, value = cv2.split(hsv)
    height, width = hue.shape
    pitch = width * 0.03
    ink = {
        "+": ((hue < 11) | (hue >= 165)) & (saturation >= 85),
        "-": (hue >= 84) & (hue < 137) & (saturation >= 85),
    }
    candidates = hole_centers(value, pitch)
    banks = []
    layouts = ((34, (6, 13, 20, 27)), (29, (5, 11, 17, 23)), (30, ()))
    for side, start, stop in (("top", 0, height // 5), ("bottom", height * 4 // 5, height)):
        stripes = {}
        for sign, mask in ink.items():
            lines = cv2.HoughLinesP(
                mask[start:stop].astype(np.uint8), 1, np.pi / 360, width // 5,
                minLineLength=width // 2, maxLineGap=width // 12,
            )
            if lines is None:
                continue
            segments = [
                (abs(x2 - x1), (y2 - y1) / (x2 - x1), (x1 + x2) / 2, start + (y1 + y2) / 2)
                for x1, y1, x2, y2 in lines.reshape(-1, 4)
                if abs(x2 - x1) >= width // 2 and abs(y2 - y1) <= abs(x2 - x1) * 0.07
            ]
            if segments:
                _, slope, x, y = max(segments)
                stripes[sign] = (slope, y - slope * x)
        if len(stripes) != 2:
            continue
        positive, negative = map(np.asarray, (stripes["+"], stripes["-"]))
        separation = abs(np.polyval(positive - negative, width / 2))
        if not pitch <= separation <= 3.5 * pitch:
            continue
        rows = {}
        for sign, guide in (("+", (2 * positive + negative) / 3), ("-", (positive + 2 * negative) / 3)):
            nearby = candidates[np.abs(candidates[:, 1] - np.polyval(guide, candidates[:, 0])) < separation * 0.14]
            if len(nearby) < 6:
                break
            rows[sign] = nearby
        if len(rows) != 2:
            continue
        steps = np.concatenate([np.diff(np.sort(row[:, 0])) for row in rows.values()])
        steps = steps[(steps >= pitch * 0.75) & (steps <= pitch * 1.25)]
        if len(steps) < 6:
            continue
        spacing = float(np.median(steps))
        observed_x = np.sort(np.concatenate([row[:, 0] for row in rows.values()]))
        # Merge each pair of vertically aligned holes before counting gaps.
        groups = np.split(observed_x, np.flatnonzero(np.diff(observed_x) > spacing * 0.35) + 1)
        centers = np.array([np.median(group) for group in groups])
        first = max(0, round((centers[0] - width * 0.055) / spacing))
        slots = first + np.r_[0, np.cumsum(np.rint(np.diff(centers) / spacing).astype(int))]
        occupied = set(slots)
        count, gaps = next(
            ((count, gaps) for count, gaps in layouts if gaps and sum(
                gap not in occupied and gap - 1 in occupied and gap + 1 in occupied for gap in gaps
            ) >= 3),
            layouts[-1],
        )
        if slots[-1] >= count or len(occupied) < 8:
            continue
        fit = np.polyfit(slots, centers, 2)
        if np.median(np.abs(centers - np.polyval(fit, slots))) > pitch * 0.15:
            continue
        banks.append((side, rows, fit, count, gaps))
    holes = {}
    for side, rows, fit, count, gaps in banks:
        for sign, row in rows.items():
            slope, intercept = np.polyfit(row[:, 0], row[:, 1], 1)
            offsets = [offset for offset in range(count) if offset not in gaps]
            for index, offset in enumerate(offsets):
                # Six-hole groups fill all 30 virtual contacts; the older
                # five-hole layout keeps its existing column alignment.
                column = index + 1 if count == 34 else 31 - count + offset
                x = np.polyval(fit, offset)
                holes[f"{side}{sign}{column}"] = np.array([x, slope * x + intercept])
    return holes


def calibrate_terminal_holes(value: np.ndarray, rails: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    height, width = value.shape
    pitch = width * 0.03
    candidates = hole_centers(value, pitch)
    holes = {}
    for rows, label, lower, upper in (("abcde", "top", 0.215, 0.28), ("fghij", "bottom", 0.535, 0.59)):
        rails_on_side = np.array([p for name, p in rails.items() if name.startswith(label + "+")])
        slopes = (-0.04, -0.02, 0.0, 0.02, 0.04)
        if len(rails_on_side) > 1:
            slope = float(np.polyfit(rails_on_side[:, 0], rails_on_side[:, 1], 1)[0])
            slopes = (slope - 0.012, slope, slope + 0.012)
        grid = np.rint(
            np.arange(round(lower * height), round(upper * height))[:, None, None]
            + np.arange(pitch * 0.73, pitch * 1.15, 0.5)[None, :, None] * np.arange(5)[None, None, :]
        ).astype(int)
        best = 0
        row_points = []
        for slope in slopes:
            straight_y = candidates[:, 1] - slope * (candidates[:, 0] - width / 2)
            counts = np.bincount(np.rint(straight_y).astype(int).clip(0, height - 1), minlength=height)
            support = np.convolve(counts, np.ones(7, dtype=int), mode="same")[grid]
            score = np.where(support.min(axis=2) >= 6, support.sum(axis=2), 0)
            match = np.unravel_index(score.argmax(), score.shape)
            if score[match] > best:
                best = score[match]
                row_points = [candidates[np.abs(straight_y - y) <= 4] for y in grid[match]]
        fits = {}
        column_support = []
        for name, points in zip(rows, row_points):
            xs = np.sort(points[:, 0])
            steps = np.diff(xs)
            steps = steps[(steps >= pitch * 0.75) & (steps <= pitch * 1.25)]
            if len(steps) < 5:
                continue
            spacing = float(np.median(steps))
            columns = np.rint((points[:, 0] - width * 0.935) / spacing) + 30
            dx, origin = np.polyfit(columns, points[:, 0], 1)
            aligned = np.abs(points[:, 0] - (origin + columns * dx)) <= pitch * 0.15
            if np.count_nonzero(aligned) < 6:
                continue
            slope, intercept = np.polyfit(points[aligned, 0], points[aligned, 1], 1)
            fits[name] = (dx, origin, slope, intercept)
            within_board = (points[:, 0] >= width * 0.035) & (points[:, 0] <= width * 0.96)
            column_support.extend(np.unique(columns[aligned & within_board]))
        physical_columns, counts = np.unique(column_support, return_counts=True)
        supported_columns = physical_columns[counts >= 2]
        columns = np.arange(1, 31)
        # The editor has 30 columns. Map wider boards across the same span
        # so terminals on the left can still be matched to the imported board.
        if len(supported_columns) and supported_columns[-1] - supported_columns[0] >= 30:
            columns = np.linspace(supported_columns[0], supported_columns[-1], 30)
        for name, (dx, origin, slope, intercept) in fits.items():
            for column, physical_column in enumerate(columns, 1):
                x = origin + dx * physical_column
                holes[f"{name}{column}"] = np.array([x, slope * x + intercept])
        observed_rows = [index for index, row in enumerate(rows) if row in fits]
        for first, last in zip(observed_rows, observed_rows[1:]):
            if last - first < 2:
                continue
            start = np.array([holes[f"{rows[first]}{column}"] for column in range(1, 31)])
            end = np.array([holes[f"{rows[last]}{column}"] for column in range(1, 31)])
            step = (end - start) / (last - first)
            if not pitch * 0.55 <= np.median(step[:, 1]) <= pitch * 1.25:
                continue
            if np.median(np.abs(step[:, 0])) > pitch * 0.3:
                continue
            for index in range(first + 1, last):
                for column, point in enumerate(start + (index - first) * step, 1):
                    holes[f"{rows[index]}{column}"] = point
    return holes


def wire_hole_at(
    tip: np.ndarray, inside: np.ndarray, holes: dict[str, np.ndarray], pitch: float, used: set[str],
    extend: bool = False,
) -> str | None:
    ranked = sorted(
        (float(np.linalg.norm(point - tip)), name) for name, point in holes.items() if name not in used
    )
    if not ranked:
        return None
    if ranked[0][0] > pitch * 0.72:
        direction = tip - inside
        length = np.linalg.norm(direction)
        if not extend or not length:
            return None
        direction = direction / length
        projected = tip + direction * pitch * 0.55
        forward = [
            (float(np.linalg.norm(holes[name] - projected)), name)
            for distance, name in ranked if distance <= pitch * 1.15 and np.dot(holes[name] - tip, direction) > 0
        ]
        candidates = sorted(forward)
        if candidates and candidates[0][0] < pitch * 0.48 and (
            len(candidates) == 1 or candidates[1][0] - candidates[0][0] > pitch * 0.18
        ):
            return candidates[0][1]
        return None
    distance, name = ranked[0]
    # When insulation stops between rows, use the direction of the visible tip.
    crowded = any(np.linalg.norm(holes[occupied] - tip) < distance for occupied in used)
    if not crowded and len(ranked) > 1 and ranked[1][0] - distance < pitch * 0.13:
        other = ranked[1][1]
        same_rail_bank = any(name.startswith(bank) and other.startswith(bank) for bank in ("top", "bottom"))
        if not same_rail_bank:
            direction = tip - inside
            norm = float(np.linalg.norm(direction))
            if norm:
                extended = tip + direction * (pitch * 0.28 / norm)
                name = min((name, other), key=lambda key: np.linalg.norm(holes[key] - extended))
    return name


def align_short_rail_pair(wires, holes, pitch, width, height):
    if len(wires) != 2:
        return
    # The outer bends of touching sleeves can shift both apparent rail tips
    # together. Compare the pair with the adjacent terminal-bank columns.
    first, second = wires
    rail = (first["fromHole"] or "")[:4]
    if rail not in ("top+", "top-") or not all(
        (wire["fromHole"] or "").startswith(rail) and (wire["toHole"] or "").startswith("a")
        for wire in wires
    ):
        return
    terminal_columns = [int(wire["toHole"][1:]) for wire in wires]
    rail_columns = [int(wire["fromHole"][4:]) for wire in wires]
    if terminal_columns[1] != terminal_columns[0] + 1 or any(
        rail_column != terminal + 1 for rail_column, terminal in zip(rail_columns, terminal_columns)
    ):
        return
    for wire, column in zip(wires, terminal_columns):
        target = holes.get(f"{rail}{column}")
        if target is None and column == 1:
            second_hole = holes.get(f"{rail}2")
            third_hole = holes.get(f"{rail}3")
            if second_hole is not None and third_hole is not None:
                target = 2 * second_hole - third_hole
        tip = np.array([(wire["from"]["x"] + 0.5) * width, (wire["from"]["y"] + 0.5) * height])
        if target is None or np.linalg.norm(target - tip) > pitch:
            return
    first["fromHole"] = f"{rail}{terminal_columns[0]}"
    second["fromHole"] = f"{rail}{terminal_columns[1]}"


def calibrated_holes(hsv: np.ndarray, grid: tuple[np.ndarray, float] | None) -> dict[str, np.ndarray]:
    if grid:
        holes = calibrate_wide_rail_holes(hsv, grid)
        holes.update(wide_board_holes(hsv[:, :, 2], grid, holes))
    else:
        holes = calibrate_rail_holes(hsv)
        holes.update(calibrate_terminal_holes(hsv[:, :, 2], holes))
    return holes


def wiring_evidence(wires: list[dict[str, Any]]) -> tuple[int, int]:
    pairs = {
        tuple(sorted((wire["fromHole"], wire["toHole"])))
        for wire in wires
        if wire["fromHole"] and wire["toHole"] and wire["fromHole"] != wire["toHole"]
    }
    rail_jumpers = sum(
        a.startswith(("top", "bottom")) != b.startswith(("top", "bottom")) for a, b in pairs
    )
    return len(pairs), rail_jumpers


def improves_wiring(previous: tuple[int, int], candidate: tuple[int, int]) -> bool:
    total, rail_jumpers = candidate
    old_total, old_rail_jumpers = previous
    # Rectification can change marginal matches by one. Require corroboration
    # before replacing the calibration used for the entire imported circuit.
    return (
        total >= old_total and rail_jumpers >= old_rail_jumpers
        and (total - old_total + rail_jumpers - old_rail_jumpers >= 2)
    )


def detect_wires(
    image: Image.Image, headers: list[Detection], grid: tuple[np.ndarray, float] | None = None,
    holes: dict[str, np.ndarray] | None = None,
) -> list[dict[str, Any]]:
    rgb = np.asarray(image)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    hue, saturation, value = cv2.split(hsv)
    height, width = hue.shape
    pitch = width * 0.03
    hole_pitch = float(np.median(np.diff(grid[0]))) if grid else pitch
    if holes is None:
        holes = calibrated_holes(hsv, grid)
    colored = (saturation >= 125) & (value >= 75)
    masks = [
        (((saturation >= 85) & (value >= 75)) & ((hue < 11) | (hue >= 165)), True),
        (colored & (hue >= 11) & (hue < 38), False),
        (colored & (hue >= 38) & (hue < 84), False),
        (colored & (hue >= 84) & (hue < 137), True),
        (colored & (hue >= 137) & (hue < 165), False),
        (value < 65, False),
    ]
    wires = []
    kernel = np.ones((3, 3), np.uint8)
    for mask_index, (mask, check_rails) in enumerate(masks):
        mask = mask.astype(np.uint8)
        for header in headers:
            x1, y1, x2, y2 = map(int, header.box)
            mask[y1:y2, x1:x2] = 0
        # Rail markings can still slope slightly after rectification.
        if check_rails:
            rails = mask.copy()
            rails[height // 4:height * 3 // 4] = 0
            lines = cv2.HoughLinesP(
                rails, 1, np.pi / 360, width // 5,
                minLineLength=width // 2, maxLineGap=width // 14,
            )
            if lines is not None:
                # Keep steep strands that cross the stripe. Erasing across
                # their full width joins unrelated ends to the nearest hole.
                strand_height = max(9, round(pitch * 0.5) | 1)
                strands = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((strand_height, 1), np.uint8))
                for x1, y1, x2, y2 in lines.reshape(-1, 4):
                    if abs(y2 - y1) <= abs(x2 - x1) * 0.1:
                        cv2.line(mask, (x1, y1), (x2, y2), 0, 7)
                mask |= strands
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
        _, labels, regions, _ = cv2.connectedComponentsWithStats(mask)
        for index, (x, y, w, h, area) in enumerate(regions[1:], 1):
            if max(w, h) < pitch or area > pitch * max(w, h) * 2:
                continue
            if x == 0 or y == 0 or x + w == width or y + h == height:
                continue
            region = labels[y:y + h, x:x + w] == index
            path = trace_wire(region)
            length = len(path) - 1
            paths = []
            split_by_saturation = False
            if length >= pitch and 2 <= area / length <= pitch * 0.65:
                paths = [path]
            elif mask_index == 0 and length >= pitch and area / length > pitch * 0.65:
                paths = separate_touching_wires(region, pitch)
                if not paths and pitch <= h <= pitch * 4 and pitch <= w <= pitch * 2.5 and h > w:
                    paths = separate_touching_wires(region, pitch, saturation[y:y + h, x:x + w])
                    split_by_saturation = bool(paths)
                if not paths and min(w, h) < max(w, h) * 0.55 and area / length <= pitch * 0.90:
                    paths = [path]
            used_holes: set[str] = set()
            region_start = len(wires)
            for path in paths:
                if np.linalg.norm(np.subtract(path[0], path[-1])) < pitch * 0.8:
                    continue
                contour = np.asarray(path, dtype=np.int32).reshape(-1, 1, 2)
                route = cv2.approxPolyDP(contour, 3, False).reshape(-1, 2)
                points = [
                    {"x": float((px + x) / (width - 1) - 0.5), "y": float((py + y) / (height - 1) - 0.5)}
                    for py, px in route
                ]
                color = "#" + "".join(f"{int(channel):02x}" for channel in np.median(rgb[y:y + h, x:x + w][region], axis=0))
                step = min(10, len(path) - 1)
                tips = [
                    (np.array([tip[1] + x, tip[0] + y]), np.array([inner[1] + x, inner[0] + y]))
                    for tip, inner in ((path[0], path[step]), (path[-1], path[-step - 1]))
                ]
                ends = []
                for tip, inner in tips:
                    hole = wire_hole_at(tip, inner, holes, hole_pitch, used_holes, extend=grid is not None)
                    ends.append(hole)
                    if hole:
                        used_holes.add(hole)
                if grid is None and (ends[0] is None) != (ends[1] is None):
                    missing = 0 if ends[0] is None else 1
                    tip, inner = tips[missing]
                    hole = wire_hole_at(tip, inner, holes, hole_pitch, used_holes, extend=True)
                    if hole:
                        ends[missing] = hole
                        used_holes.add(hole)
                wires.append({
                    "from": points[0], "to": points[-1], "via": points[1:-1], "color": color,
                    "fromHole": ends[0], "toHole": ends[1],
                })
            if split_by_saturation and grid is None:
                align_short_rail_pair(wires[region_start:], holes, hole_pitch, width - 1, height - 1)
    return wires


def measure_board(rectified: Image.Image):
    hsv = cv2.cvtColor(np.asarray(rectified), cv2.COLOR_RGB2HSV)
    grid = wide_terminal_grid(np.ascontiguousarray(hsv[:, :, 2]))
    holes = calibrated_holes(hsv, grid)
    headers = detect_pin_headers(rectified)
    wires = detect_wires(rectified, headers, grid, holes)
    return grid, holes, headers, wires


def terminal_corners(holes: dict[str, np.ndarray], columns: int) -> np.ndarray | None:
    names = ("a1", f"a{columns}", f"j{columns}", "j1")
    if all(name in holes for name in names):
        return np.float32([holes[name] for name in names])
    return None


def grid_alignment(observed: np.ndarray | None, width: int, height: int) -> np.ndarray | None:
    if observed is None:
        return None
    left, right = observed[[0, 3], 0].mean(), observed[[1, 2], 0].mean()
    top, bottom = observed[:2, 1].mean(), observed[2:, 1].mean()
    if right - left < width * 0.75 or bottom - top < height * 0.4:
        return None
    aligned = np.float32([[left, top], [right, top], [right, bottom], [left, bottom]])
    shift = np.abs(aligned - observed)
    # Only correct residual skew. An incomplete grid can put the end columns in the wrong place.
    if shift.max() <= 1 or (shift > [width * 0.03, height * 0.05]).any():
        return None
    return cv2.getPerspectiveTransform(observed, aligned)


def analyze_board_geometry(image_rgb: np.ndarray, corners: np.ndarray, aspect_ratio: float):
    rectified, transform = rectify_board(image_rgb, corners, aspect_ratio)
    grid, holes, headers, wires = measure_board(rectified)
    columns = len(grid[0]) if grid is not None else 30
    correction = grid_alignment(terminal_corners(holes, columns), *rectified.size)
    if correction is not None:
        corrected_transform = correction @ transform
        corrected = Image.fromarray(cv2.warpPerspective(image_rgb, corrected_transform, rectified.size))
        new_grid, new_holes, new_headers, new_wires = measure_board(corrected)
        previous_wiring = wiring_evidence(wires)
        new_wiring = wiring_evidence(new_wires)
        same_layout = new_grid is None if grid is None else new_grid is not None and len(new_grid[0]) == columns
        if (
            same_layout
            and holes.keys() <= new_holes.keys()
            and len(new_headers) >= len(headers)
            and all(new >= previous for new, previous in zip(new_wiring, previous_wiring))
        ):
            return corrected, corrected_transform, new_grid, new_holes, new_headers, new_wires
    return rectified, transform, grid, holes, headers, wires


def sam_board_input(rectified: Image.Image, transform: np.ndarray, observed: np.ndarray | None) -> dict[str, Any]:
    width, height = rectified.size
    margin = round(width * 0.05)
    pad = np.array([[1, 0, margin], [0, 1, margin], [0, 0, 1]], dtype=np.float64)
    frame = pad
    # Anchor the detector's tiles to the terminal grid when it agrees with the board outline.
    target = np.float32([[0.055, 0.25], [0.935, 0.25], [0.935, 0.75], [0.055, 0.75]]) * np.float32([width, height])
    if observed is not None and np.all(np.abs(observed - target) <= [width * 0.045, height * 0.06]):
        aligned = cv2.getPerspectiveTransform(observed, target + margin)
        outline = np.float32([[[0, 0], [width - 1, 0], [width - 1, height - 1], [0, height - 1]]])
        edges = cv2.perspectiveTransform(outline, aligned)
        if np.all(edges >= 0) and np.all(edges < [width + 2 * margin, height + 2 * margin]):
            frame = aligned
    normalized = cv2.warpPerspective(
        np.asarray(rectified), frame, (width + 2 * margin, height + 2 * margin), borderValue=(128, 128, 128),
    )
    with io.BytesIO() as data:
        Image.fromarray(normalized).save(data, format="PNG")
        png = base64.b64encode(data.getvalue()).decode("ascii")
    return {
        "png": png, "width": normalized.shape[1], "height": normalized.shape[0],
        "toPhoto": np.linalg.inv(frame @ transform).tolist(),
    }


def save_outputs(
    image_path: Path,
    image_rgb: np.ndarray,
    board_corners: np.ndarray,
    board_detection: Detection,
    detections: list[Detection],
    board_width: float,
    board_height: float,
    output_dir: Path,
) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    components = []
    for index, detection in enumerate(detections, start=1):
        pixel_points = box_keypoints(detection.box)
        board_points = project_points(board_corners, pixel_points, board_width, board_height)
        components.append(
            {
                "id": f"C{index:02d}",
                "class": detection.label,
                "confidence": round(detection.score, 4),
                "points": {
                    name: {
                        "pixel": {"x": round(point[0], 2), "y": round(point[1], 2)},
                        "board": board_points[name],
                    }
                    for name, point in pixel_points.items()
                },
            }
        )

    payload = {
        "image": image_path.name,
        "coordinate_system": {
            "origin": "center of the breadboard",
            "x_direction": "along the columns, left to right",
            "y_direction": "across the rows, top to bottom",
            "units": "model units; not calibrated millimeters",
            "width": board_width,
            "height": board_height,
        },
        "breadboard": {
            "confidence": round(board_detection.score, 4),
            "corners_pixel": {
                name: {"x": round(float(point[0]), 2), "y": round(float(point[1]), 2)}
                for name, point in zip(("P1", "P2", "P3", "P4"), board_corners)
            },
        },
        "components": components,
    }
    json_path = output_dir / f"{image_path.stem}.json"
    json_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")

    annotated = cv2.cvtColor(image_rgb, cv2.COLOR_RGB2BGR)
    cv2.polylines(annotated, [board_corners.astype(np.int32)], True, (60, 200, 80), 3)
    for name, point in zip(("P1", "P2", "P3", "P4"), board_corners.astype(int)):
        cv2.circle(annotated, tuple(point), 7, (60, 200, 80), -1)
        cv2.putText(annotated, name, tuple(point + [8, -8]), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (30, 120, 40), 2)
    for component, detection in zip(components, detections):
        x1, y1, x2, y2 = (int(round(value)) for value in detection.box)
        color = (40, 100, 235)
        cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 2)
        cv2.putText(
            annotated,
            f"{component['id']} {detection.label} {detection.score:.2f}",
            (x1, max(20, y1 - 8)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            color,
            2,
        )
        for name, point in component["points"].items():
            px, py = (int(round(point["pixel"][axis])) for axis in ("x", "y"))
            cv2.circle(annotated, (px, py), 4 if name == "centro" else 3, (20, 20, 235), -1)
            cv2.putText(annotated, name, (px + 4, py - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (20, 20, 180), 1)
    image_path_out = output_dir / f"{image_path.stem}_annotated.jpg"
    if not cv2.imwrite(str(image_path_out), annotated):
        raise OSError(f"No se pudo guardar la imagen anotada: {image_path_out}")

    print(f"\n{image_path.name}: {len(components)} componente(s)")
    for component in components:
        print(f"  {component['id']} {component['class']} ({component['confidence']:.2f})")
        for name, points in component["points"].items():
            board = points["board"]
            print(
                f"    {name}: imagen ({points['pixel']['x']:.1f}, {points['pixel']['y']:.1f})"
                f" -> tablero ({board['x']:.2f}, {board['y']:.2f})"
            )
    print(f"  JSON: {json_path}")
    print(f"  Imagen anotada: {image_path_out}")


def process_image(
    image_path: Path,
    processor: Any,
    model: Any,
    device: torch.device,
    threshold: float,
    board_width: float,
    board_height: float,
    output_dir: Path | None,
    include_sam_input: bool = False,
) -> dict[str, Any] | None:
    try:
        with Image.open(image_path) as source:
            if output_dir is None and (
                source.format not in {"JPEG", "PNG", "BMP", "WEBP"}
                or source.width * source.height > 25_000_000
            ):
                raise UnidentifiedImageError("Formato o dimensiones no compatibles.")
            image = ImageOps.exif_transpose(source).convert("RGB")
    except (OSError, Image.DecompressionBombError) as error:
        if output_dir is not None:
            raise
        raise UnidentifiedImageError("No se pudo leer la foto.") from error
    if output_dir is None and all(high == low for low, high in image.getextrema()):
        return {"breadboard": False, "components": []}
    image_rgb = np.asarray(image)
    detections = detect_objects(image, processor, model, device, threshold)
    boards = [item for item in detections if item.label == BOARD_LABEL]
    aspect_ratio = board_width / board_height
    board_detection = max(boards, key=lambda item: item.score, default=None)
    board_proposals = sorted(
        (
            item for item in detections
            if item.label != "wire"
            and (item.box[2] - item.box[0]) * (item.box[3] - item.box[1]) >= image.width * image.height * 0.045
        ),
        key=lambda item: item.score, reverse=True,
    )
    board_corners = None
    corner_error = None
    if board_detection is not None:
        try:
            board_corners = detect_board_corners(image_rgb, board_detection.box)
        except ValueError as error:
            corner_error = error
    if board_corners is None:
        for candidate in board_proposals:
            board_corners = recover_board_from_detection(image_rgb, candidate, aspect_ratio)
            if board_corners is not None:
                break
    if board_corners is None:
        board_corners = find_board_by_contours(image_rgb, aspect_ratio)
    if board_corners is None and model is not None:
        proposals = detect_objects(image, processor, model, device, threshold, board_only=True)
        for proposal in sorted(proposals, key=lambda item: item.score, reverse=True):
            if proposal.label != BOARD_LABEL:
                continue
            board_corners = recover_board_from_detection(image_rgb, proposal, aspect_ratio)
            if board_corners is not None:
                board_detection = proposal
                break
    geometry = None
    if output_dir is None and board_corners is not None:
        geometry = analyze_board_geometry(image_rgb, board_corners, aspect_ratio)
        if geometry[2] is not None:
            evidence = wiring_evidence(geometry[-1])
            for proposal in board_proposals[:3]:
                corners = recover_board_from_detection(image_rgb, proposal, aspect_ratio)
                if corners is None or np.max(np.linalg.norm(board_corners - corners, axis=1)) < min(image.size) * 0.015:
                    continue
                alternative = analyze_board_geometry(image_rgb, corners, aspect_ratio)
                if alternative[2] is None or abs(len(alternative[2][0]) - len(geometry[2][0])) > 8:
                    continue
                candidate_evidence = wiring_evidence(alternative[-1])
                if improves_wiring(evidence, candidate_evidence):
                    board_corners, geometry, evidence = corners, alternative, candidate_evidence
    controllers = [item for item in detections if is_arduino_detection(item, image_rgb, board_corners, aspect_ratio)]
    if output_dir is None and model is not None and not controllers:
        proposals = (
            detect_external_arduinos(image, board_corners, processor, model, device, threshold)
            if board_corners is not None
            else detect_objects(image, processor, model, device, threshold, arduino_only=True)
        )
        controllers = [
            item for item in proposals if is_arduino_detection(item, image_rgb, board_corners, aspect_ratio)
        ]
    detections = [item for item in detections if item.label != ARDUINO_LABEL] + controllers
    external = []
    controller_boxes = [item.box for item in controllers]
    for item in detections:
        if item.label in {BOARD_LABEL, "wire"}:
            continue
        x, y = box_keypoints(item.box)["centro"]
        if board_corners is not None and cv2.pointPolygonTest(board_corners, (x, y), False) >= 0:
            continue
        if board_corners is None and item.label != ARDUINO_LABEL:
            continue
        if item.label != ARDUINO_LABEL and any(
            left <= x <= right and top <= y <= bottom for left, top, right, bottom in controller_boxes
        ):
            continue
        x1, y1, x2, y2 = item.box
        if item.label == "resistor" and max(x2 - x1, y2 - y1) > max(image.size) * 0.22:
            continue
        external.append({"label": item.label, "box": item.box, "x": x / image.width - 0.5,
                         "y": y / image.height - 0.5, "external": True})
    if board_corners is None:
        if output_dir is None and external:
            return {"breadboard": False, "image": {"width": image.width, "height": image.height},
                    "components": external, **({"error": str(corner_error)} if corner_error else {})}
        if corner_error is not None:
            if output_dir is not None:
                raise corner_error
            return {"error": str(corner_error), "breadboard": False, "components": []}
        if output_dir is None:
            return {"breadboard": False, "components": []}
        raise ValueError(
            f"No detecté el protoboard en {image_path.name}. "
            "Asegúrate de que se vea completo y prueba una foto con mejor contraste."
        )
    if board_detection is None or corner_error is not None:
        bounds = (*board_corners.min(axis=0), *board_corners.max(axis=0))
        board_detection = Detection(BOARD_LABEL, 0.0, bounds)
    components = [
        item for item in detections
        if item.label not in {BOARD_LABEL, ARDUINO_LABEL}
        and (item.label == "wire" or not is_board_sized(item, board_corners))
        and cv2.pointPolygonTest(board_corners, tuple(box_keypoints(item.box)["centro"]), False) >= 0
    ]
    if geometry is None:
        rectified, transform = rectify_board(image_rgb, board_corners, aspect_ratio)
        grid, holes, headers, wires = None, {}, detect_pin_headers(rectified), []
    else:
        rectified, transform, grid, holes, headers, wires = geometry
    width, height = rectified.width - 1, rectified.height - 1
    calibration = {
        "breadboard": True,
        "image": {"width": image.width, "height": image.height},
        "homography": transform.tolist(),
        "rectified": {"width": width, "height": height},
    }
    rectified_board = Detection(BOARD_LABEL, board_detection.score, (0, 0, width, height))
    details = detail_detections(rectified, rectified_board, processor, model, device, threshold)
    projected = [transform_detection(item, transform) for item in components]
    projected = [item for item in projected if not is_rail_sized_resistor(item, width, height)]
    details = [item for item in details if not is_rail_sized_resistor(item, width, height)]
    # Prefer detections made in the same board frame across differently cropped imports.
    components = merge_detail_detections(projected, details, prefer_details=include_sam_input)
    dip_packages = []
    if grid:
        dip_packages = detect_dip_packages(rectified, float(np.median(np.diff(grid[0]))))
    components = [
        item for item in components
        if not any(
            header.box[0] <= x <= header.box[2] and header.box[1] <= y <= header.box[3]
            for x, y in [box_keypoints(item.box)["centro"]]
            for header in headers
        )
        and not any(
            package.box[0] <= x <= package.box[2] and package.box[1] <= y <= package.box[3]
            for x, y in [box_keypoints(item.box)["centro"]]
            for package in dip_packages
        )
    ] + headers + dip_packages
    if output_dir is None:
        inverse = np.linalg.inv(transform)
        sam_input = {}
        if include_sam_input:
            columns = len(grid[0]) if grid is not None else 30
            try:
                sam_input["samInput"] = sam_board_input(rectified, transform, terminal_corners(holes, columns))
            except (cv2.error, np.linalg.LinAlgError, OSError):
                logging.getLogger(__name__).warning("No se pudo preparar la foto rectificada para SAM 3.", exc_info=True)
        rail_bridges = []
        if grid:
            # The detected board bounds can cut off the outer rail markings.
            padding = round(rectified.height * 0.12)
            offset = np.array([[1, 0, 0], [0, 1, padding], [0, 0, 1]])
            rail_image = cv2.warpPerspective(
                image_rgb, offset @ transform, (rectified.width, rectified.height + 2 * padding),
            )
            rail_bridges = wide_rail_bridges(rail_image, grid[0], padding)
        return {
            **calibration,
            **sam_input,
            "boardNearImageEdge": bool(
                np.any(board_corners <= 2) or np.any(board_corners >= np.array(image.size) - 3)
            ),
            **({
                "columns": (grid[0] / width - 0.5).tolist(),
                "railSplitAfter": len(grid[0]) // 2,
                "railBridges": rail_bridges,
            } if grid else {}),
            "holes": {name: {"x": float(x / width - 0.5), "y": float(y / height - 0.5)}
                      for name, (x, y) in holes.items()},
            "wires": wires,
            "components": external + [
                {
                    "x": x / width - 0.5,
                    "y": y / height - 0.5,
                    "label": item.label,
                    "vertical": item.label == "resistor" and item.box[3] - item.box[1] > item.box[2] - item.box[0],
                    "box": transform_detection(item, inverse).box,
                    **({"dipPackage": True} if item in dip_packages else {}),
                }
                for item in components
                for x, y in [box_keypoints(item.box)["centro"]]
            ],
        }
    inverse = np.linalg.inv(transform)
    save_outputs(
        image_path,
        image_rgb,
        board_corners,
        board_detection,
        [transform_detection(item, inverse) for item in components],
        board_width,
        board_height,
        output_dir,
    )
    return None


def analyze_uploaded_photo(
    image_path: Path,
    processor: Any,
    model: Any,
    device: torch.device,
    threshold: float = 0.22,
    board_width: float = 400.0,
    board_height: float = 230.0,
    *,
    include_sam_input: bool = False,
) -> dict[str, Any]:
    try:
        return process_image(
            image_path, processor, model, device, threshold, board_width, board_height, None,
            include_sam_input=include_sam_input,
        )
    except UnidentifiedImageError:
        return {"error": "No se pudo leer la imagen. Usa JPG, PNG, BMP o WebP de hasta 25 megapíxeles."}


def main() -> int:
    parser = argparse.ArgumentParser(description="Detecta componentes y mapea sus puntos al plano del protoboard.")
    parser.add_argument("--input-dir", type=Path, default=INPUT_DIR, help="Carpeta con imágenes de entrada.")
    parser.add_argument("--import-image", type=Path, help="Analiza una foto y devuelve JSON para el editor.")
    parser.add_argument("--sam-input", action="store_true", help="Incluye la imagen rectificada para SAM 3.")
    parser.add_argument("--output-dir", type=Path, default=OUTPUT_DIR, help="Carpeta para JSON e imágenes anotadas.")
    parser.add_argument("--threshold", type=float, default=0.22, help="Umbral de confianza del detector.")
    parser.add_argument("--board-width", type=float, default=400.0, help="Ancho del tablero en unidades de modelo.")
    parser.add_argument("--board-height", type=float, default=230.0, help="Alto del tablero en unidades de modelo.")
    args = parser.parse_args()
    if not 0 < args.threshold < 1:
        parser.error("--threshold debe estar entre 0 y 1.")
    if args.board_width <= 0 or args.board_height <= 0:
        parser.error("--board-width y --board-height deben ser mayores que cero.")

    if args.import_image:
        processor, model, device = load_detector()
        payload = analyze_uploaded_photo(
            args.import_image, processor, model, device,
            args.threshold, args.board_width, args.board_height,
            include_sam_input=args.sam_input,
        )
        print(json.dumps(payload, allow_nan=False))
        return 0

    images = sorted(
        path for path in args.input_dir.iterdir()
        if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES
    ) if args.input_dir.is_dir() else []
    if not images:
        raise FileNotFoundError(f"No hay imágenes compatibles en {args.input_dir}. Copia una foto a esa carpeta.")

    print(f"Cargando {MODEL_ID}. La primera ejecución descarga el modelo; las fotos se procesan localmente.")
    processor, model, device = load_detector()
    print(f"Dispositivo: {device}")
    for image_path in images:
        process_image(
            image_path,
            processor,
            model,
            device,
            args.threshold,
            args.board_width,
            args.board_height,
            args.output_dir,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
