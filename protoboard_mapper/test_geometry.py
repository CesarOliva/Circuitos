import unittest
from base64 import b64decode
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import cv2
import numpy as np
from PIL import Image

from analyze import (
    Detection,
    PROMPTS,
    align_short_rail_pair,
    box_keypoints,
    calibrate_rail_holes,
    calibrate_terminal_holes,
    canonical_label,
    detect_board_corners,
    detect_dip_packages,
    detect_pin_headers,
    detect_wires,
    separate_touching_wires,
    detail_label,
    is_board_sized,
    is_resistor_group,
    is_rail_sized_resistor,
    improves_wiring,
    merge_detail_detections,
    order_corners,
    process_image,
    project_points,
    rectify_board,
    remove_duplicate_boxes,
    sam_board_input,
    transform_detection,
    wide_rail_bridges,
    wide_terminal_grid,
    wire_hole_at,
    wiring_evidence,
)


class CoordinateMappingTests(unittest.TestCase):
    def test_sam_frame_and_wire_connections_match_across_crops(self):
        scene = np.full((440, 800, 3), (104, 115, 54), dtype=np.uint8)
        board = scene[65:275, 90:720]
        board[:] = (226, 224, 206)
        for y in (10, 193):
            cv2.line(board, (16, y), (614, y), (190, 88, 82), 2)
        for y in (45, 55, 65, 75, 85, 120, 130, 140, 150, 160):
            for x in range(22, 615, 10):
                cv2.rectangle(board, (x - 2, y - 2), (x + 2, y + 2), (50, 50, 45), -1)
        cv2.line(board, (142, 55), (262, 85), (25, 155, 85), 5)

        with TemporaryDirectory() as directory, patch("analyze.detect_objects", return_value=[]):
            path = Path(directory) / "board.png"
            results = []
            for image in (scene, scene[49:289, 72:738]):
                Image.fromarray(image).save(path)
                results.append(process_image(path, None, None, None, 0.22, 400, 230, None, include_sam_input=True))
            with patch("analyze.sam_board_input", side_effect=cv2.error("warpPerspective failed")), self.assertLogs("analyze"):
                without_sam_input = process_image(path, None, None, None, 0.22, 400, 230, None, include_sam_input=True)
        full, cropped = results
        self.assertEqual(without_sam_input, {key: value for key, value in cropped.items() if key != "samInput"})
        self.assertTrue(full["breadboard"] and cropped["breadboard"])
        frames = []
        connections = []
        anchors = np.float32([[[84, 155], [440, 270], [788, 385]]])
        photo_points = []
        for result in results:
            with Image.open(BytesIO(b64decode(result["samInput"]["png"]))) as frame:
                self.assertEqual(frame.size, (880, 540))
                frames.append(np.array(frame, dtype=np.int16))
            connections.append({frozenset((wire["fromHole"], wire["toHole"])) for wire in result["wires"]})
            photo_points.append(cv2.perspectiveTransform(anchors, np.array(result["samInput"]["toPhoto"])))
        self.assertLess(np.mean(np.abs(frames[0] - frames[1])), 8)
        np.testing.assert_allclose(full["columns"], cropped["columns"], atol=0.003)
        self.assertEqual(connections, [{frozenset(("b13", "e25"))}] * 2)
        np.testing.assert_allclose(photo_points[0] - photo_points[1], np.broadcast_to([72, 49], anchors.shape), atol=1.5)

    def test_sam_frame_aligns_a_supported_shifted_grid_and_keeps_photo_coordinates(self):
        image = Image.new("RGB", (800, 460), (225, 225, 225))
        observed = np.float32([[52, 121], [756, 121], [756, 351], [52, 351]])
        result = sam_board_input(image, np.eye(3), observed)
        with Image.open(BytesIO(b64decode(result["png"]))) as normalized:
            self.assertEqual(normalized.size, (880, 540))
            self.assertEqual(normalized.getpixel((0, 0)), (128, 128, 128))
        target = np.float32([[[84, 155], [788, 155], [788, 385], [84, 385]]])
        np.testing.assert_allclose(cv2.perspectiveTransform(target, np.array(result["toPhoto"]))[0], observed, atol=0.001)

    def test_sam_frame_adds_padding_when_grid_does_not_align(self):
        image = Image.new("RGB", (800, 460), (225, 225, 225))
        observed = np.float32([[140, 115], [680, 115], [680, 345], [140, 345]])
        result = sam_board_input(image, np.eye(3), observed)

        with Image.open(BytesIO(b64decode(result["png"]))) as normalized:
            self.assertEqual(normalized.size, (880, 540))
            self.assertEqual(normalized.getpixel((0, 0)), (128, 128, 128))
            self.assertEqual(normalized.getpixel((40, 40)), (225, 225, 225))
        np.testing.assert_allclose(result["toPhoto"], [[1, 0, -40], [0, 1, -40], [0, 0, 1]])

    def test_alternate_calibration_preserves_supported_wire_connections(self):
        evidence = wiring_evidence([
            {"fromHole": "a1", "toHole": "b2"},
            {"fromHole": "b2", "toHole": "a1"},
            {"fromHole": "j8", "toHole": "bottom-8"},
            {"fromHole": None, "toHole": "a1"},
            {"fromHole": "a2", "toHole": "a2"},
        ])
        self.assertEqual(evidence, (2, 1))
        self.assertFalse(improves_wiring(evidence, (1, 1)))
        self.assertFalse(improves_wiring(evidence, (5, 0)))
        self.assertFalse(improves_wiring(evidence, (3, 1)))
        self.assertTrue(improves_wiring(evidence, (3, 2)))

    def test_arduino_prompt_does_not_change_the_board_and_component_search(self):
        self.assertNotIn("arduino", " ".join(PROMPTS).lower())

    def test_aligns_a_short_rail_pair_only_if_both_alternatives_are_near(self):
        holes = {"top+1": np.array([25, 54]), "top+2": np.array([50, 54])}
        wires = [
            {"fromHole": "top+2", "toHole": "a1", "from": {"x": 45 / 799 - 0.5, "y": 44 / 459 - 0.5}},
            {"fromHole": "top+3", "toHole": "a2", "from": {"x": 61 / 799 - 0.5, "y": 46 / 459 - 0.5}},
        ]
        align_short_rail_pair(wires, {"top+1": np.array([10, 54]), "top+2": holes["top+2"]}, 24, 799, 459)
        self.assertEqual([wire["fromHole"] for wire in wires], ["top+2", "top+3"])
        # This rail calibration starts at column 2; infer column 1
        # from the two adjacent positions when both tips support it.
        align_short_rail_pair(wires, {"top+2": holes["top+2"], "top+3": np.array([75, 54])}, 24, 799, 459)
        self.assertEqual([wire["fromHole"] for wire in wires], ["top+1", "top+2"])

    def test_distinguishes_touching_short_jumpers_by_saturation(self):
        mask = np.zeros((70, 48), dtype=np.uint8)
        mask[5:65, 6:42] = 1
        saturation = mask * 100
        saturation[5:65, 7:20] = 210
        saturation[5:65, 27:41] = 215

        self.assertEqual(separate_touching_wires(mask, 24), [])
        self.assertEqual(separate_touching_wires(mask, 24, mask * 100), [])
        paths = separate_touching_wires(mask, 24, saturation)
        self.assertEqual(len(paths), 2)
        self.assertLess(paths[0][0][1], paths[1][0][1])
        self.assertLess(paths[0][-1][1], paths[1][-1][1])

    def test_rail_tie_keeps_the_nearest_polarity(self):
        holes = {"top+29": np.array([720, 41]), "top-29": np.array([720, 18])}
        self.assertEqual(wire_hole_at(np.array([720, 31]), np.array([720, 40]), holes, 24, set()), "top+29")

    def test_touching_parallel_jumpers_keep_their_order(self):
        mask = np.zeros((70, 200), dtype=np.uint8)
        upper = np.array([[10, 25], [75, 25], [100, 32], [125, 25], [190, 25]])
        lower = np.array([[10, 47], [75, 47], [100, 36], [125, 47], [190, 47]])
        for strand in (upper, lower):
            cv2.polylines(mask, [strand], False, 1, 9)
        paths = separate_touching_wires(mask, 24)
        self.assertEqual(len(paths), 2)
        self.assertLess(paths[0][0][0], paths[1][0][0])
        self.assertLess(paths[0][-1][0], paths[1][-1][0])

    def test_wide_grid_ignores_a_column_clipped_at_the_right_edge(self):
        value = np.full((460, 800), 225, dtype=np.uint8)
        for y in (108, 130, 152, 174, 196, 260, 281, 302, 323, 344):
            for x in range(16, 796, 13):
                cv2.rectangle(value, (x - 2, y - 2), (x + 2, y + 2), 35, -1)
            cv2.rectangle(value, (794, y - 2), (798, y + 2), 35, -1)
        grid = wide_terminal_grid(value)
        self.assertIsNotNone(grid)
        self.assertEqual(len(grid[0]), 60)

    def test_bridges_only_colored_rails_that_cross_the_cut(self):
        rgb = np.full((460, 800, 3), 225, dtype=np.uint8)
        columns = np.arange(60) * 12 + 40
        cv2.line(rgb, (30, 20), (760, 20), (210, 50, 50), 3)
        cv2.line(rgb, (30, 46), (380, 46), (50, 100, 220), 3)
        cv2.line(rgb, (410, 46), (760, 46), (50, 100, 220), 3)
        cv2.line(rgb, (30, 410), (760, 410), (50, 100, 220), 3)
        self.assertEqual(wide_rail_bridges(rgb, columns), [
            {"afterColumn": 30, "rail": "top+"},
            {"afterColumn": 30, "rail": "bottom-"},
        ])

    def test_odd_width_checks_the_center_of_the_rail(self):
        rgb = np.full((460, 800, 3), 225, dtype=np.uint8)
        columns = np.arange(63) * 12 + 24
        center = columns[31]
        cv2.line(rgb, (20, 20), (center - 6, 20), (210, 50, 50), 3)
        cv2.line(rgb, (center + 6, 20), (780, 20), (210, 50, 50), 3)
        cv2.line(rgb, (20, 46), (780, 46), (50, 100, 220), 3)
        self.assertEqual(wide_rail_bridges(rgb, columns), [{"afterColumn": 31, "rail": "top-"}])

    def test_maps_the_dip_switch_prompt_to_a_component(self):
        self.assertEqual(canonical_label("red DIP switch with white toggles"), "switch")

    def test_wide_grid_is_distinguished_from_editor_grid(self):
        for columns, pitch in ((30, 24), (60, 12), (63, 12)):
            with self.subTest(columns=columns):
                value = np.full((460, 800), 225, dtype=np.uint8)
                for y in (108, 130, 152, 174, 196, 260, 281, 302, 323, 344):
                    for column in range(columns):
                        x = 26 + pitch * column
                        cy = round(y - 0.02 * (x - 400))
                        cv2.rectangle(value, (x - 2, cy - 2), (x + 2, cy + 2), 35, -1)
                grid = wide_terminal_grid(value)
                if columns == 30:
                    self.assertIsNone(grid)
                else:
                    self.assertIsNotNone(grid)
                    self.assertEqual(len(grid[0]), columns)

    def test_imports_a_portrait_board_on_white_when_the_model_misses_it(self):
        image = np.full((460, 860, 3), 255, dtype=np.uint8)
        board = image[7:440, 290:572]
        board[:] = (215, 215, 210)
        for x, color in ((10, (208, 40, 48)), (43, (25, 118, 205)),
                         (239, (208, 40, 48)), (272, (25, 118, 205))):
            cv2.line(board, (x, 29), (x, 403), color, 2)
        for y in range(27, 411, 13):
            for x in (65, 78, 91, 104, 117, 160, 173, 186, 199, 212):
                cv2.rectangle(board, (x - 2, y - 2), (x + 2, y + 2), (42, 42, 40), -1)
        cv2.line(board, (43, 105), (78, 105), (12, 160, 60), 5)
        cv2.line(board, (80, 412), (66, 432), (20, 20, 20), 4)
        cv2.line(image, (356, 439), (341, 459), (20, 20, 20), 4)

        with TemporaryDirectory() as directory, patch("analyze.detect_objects", return_value=[]):
            path = Path(directory) / "portrait.png"
            Image.fromarray(image).save(path)
            result = process_image(path, None, None, None, 0.22, 400, 230, None)
            self.assertTrue(result["breadboard"])
            jumper = next(wire for wire in result["wires"] if wire["color"] == "#0ca03c")
            self.assertAlmostEqual(jumper["from"]["x"], jumper["to"]["x"], delta=0.035)
            self.assertLess(jumper["from"]["x"], -0.15)

            controller = Detection("arduino uno", 0.7, (600, 100, 790, 370))
            wrong_label = Detection("arduino uno", 0.8, (290, 7, 572, 440))
            image[100:370, 600:790] = (20, 98, 127)
            Image.fromarray(image).save(path)
            with patch("analyze.detect_objects", return_value=[wrong_label, controller]):
                result = process_image(path, None, None, None, 0.22, 400, 230, None)
            self.assertTrue(result["breadboard"])
            external, = [part for part in result["components"] if part.get("external")]
            self.assertEqual(external["box"], controller.box)

            board[:] = (215, 215, 210)
            Image.fromarray(image).save(path)
            self.assertFalse(process_image(path, None, None, None, 0.22, 400, 230, None)["breadboard"])

    def test_imports_wide_board_on_colored_background_with_external_arduino(self):
        image = np.full((440, 800, 3), (104, 115, 54), dtype=np.uint8)
        board = image[65:275, 90:720]
        board[:] = (226, 224, 206)
        for y in (10, 193):
            cv2.line(board, (16, y), (614, y), (190, 88, 82), 2)
        for y in (45, 55, 65, 75, 85, 120, 130, 140, 150, 160):
            for x in range(22, 615, 10):
                cv2.rectangle(board, (x - 2, y - 2), (x + 2, y + 2), (50, 50, 45), -1)
        arduino = Detection("arduino uno", 0.8, (250, 290, 410, 420))
        image[290:420, 250:410] = (20, 98, 127)
        with TemporaryDirectory() as directory, patch("analyze.detect_objects", return_value=[arduino]):
            path = Path(directory) / "colored.png"
            Image.fromarray(image).save(path)
            result = process_image(path, None, None, None, 0.22, 400, 230, None)
            self.assertTrue(result["breadboard"])
            external, = [part for part in result["components"] if part.get("external")]
            self.assertEqual(external["label"], arduino.label)
            self.assertEqual(external["box"], arduino.box)

            board[:] = (104, 115, 54)
            Image.fromarray(image).save(path)
            result = process_image(path, None, None, None, 0.22, 400, 230, None)
            self.assertFalse(result["breadboard"])
            self.assertEqual(result["components"], [external])

    def test_uses_vertical_rails_on_low_contrast_background(self):
        image = np.full((380, 260, 3), 247, dtype=np.uint8)
        cv2.line(image, (52, 52), (52, 328), (239, 167, 165), 2)
        cv2.line(image, (204, 52), (204, 328), (166, 195, 237), 2)
        corners = detect_board_corners(image, (45, 35, 215, 345))
        np.testing.assert_allclose(corners, [[45, 35], [215, 35], [215, 345], [45, 345]], atol=2)

    def test_does_not_promote_generic_or_weak_controller_proposals(self):
        self.assertEqual(canonical_label("Arduino Uno circuit board"), "arduino uno")
        for label in ("blue microcontroller development board", "microcontroller development board",
                      "Arduino board", "Arduino Nano"):
            with self.subTest(label=label):
                self.assertIsNone(canonical_label(label))

        image = np.full((320, 560, 3), (236, 235, 230), dtype=np.uint8)
        image[65:240, 55:345] = (190, 185, 174)
        image[:, 470:560] = (20, 98, 127)
        corners = np.float32([[55, 65], [345, 65], [345, 240], [55, 240]])
        proposals = [
            Detection("arduino uno", 0.34, (370, 70, 530, 210)),
            Detection("arduino uno", 0.81, (365, 70, 465, 210)),
            Detection("arduino uno", 0.78, (70, 70, 355, 245)),
            Detection("arduino uno", 0.90, (470, 0, 560, 320)),
            Detection("arduino uno", 0.90, (480, 20, 520, 80)),
            Detection("microcontroller development board", 0.91, (380, 80, 540, 220)),
        ]
        with (
            TemporaryDirectory() as directory,
            patch("analyze.detect_objects", return_value=[]),
            patch("analyze.find_board_by_contours", return_value=corners),
            patch("analyze.detect_external_arduinos", return_value=proposals) as fallback,
        ):
            path = Path(directory) / "no-arduino.png"
            Image.fromarray(image).save(path)
            result = process_image(path, None, object(), None, 0.22, 400, 230, None)
        fallback.assert_called_once()
        self.assertTrue(result["breadboard"])
        self.assertEqual(result["components"], [])

    def test_pairs_crossing_wires_from_the_visible_strands(self):
        mask = np.zeros((70, 200), dtype=np.uint8)
        cv2.line(mask, (10, 15), (190, 55), 1, 9)
        cv2.line(mask, (10, 55), (190, 15), 1, 9)

        paths = separate_touching_wires(mask, 24)

        self.assertEqual(len(paths), 2)
        self.assertLess(paths[0][0][0], paths[0][-1][0])
        self.assertGreater(paths[1][0][0], paths[1][-1][0])

    def test_terminal_calibration_uses_holes_across_both_banks(self):
        value = np.full((460, 800), 225, dtype=np.uint8)
        for y in (108, 130, 152, 174, 196, 260, 281, 302, 323, 344):
            for column in range(30):
                x = 52 + 24 * column
                cy = round(y - 0.02 * (x - 400))
                cv2.rectangle(value, (x - 3, cy - 3), (x + 3, cy + 3), 35, -1)

        holes = calibrate_terminal_holes(value, {})

        self.assertEqual(len(holes), 300)
        np.testing.assert_allclose(holes["a1"], [52, 115], atol=1)
        np.testing.assert_allclose(holes["j30"], [748, 337], atol=1)

    def test_wider_terminal_grid_keeps_both_edges_on_the_virtual_board(self):
        value = np.full((460, 800), 225, dtype=np.uint8)
        for y in (108, 130, 152, 174, 196, 260, 281, 302, 323, 344):
            for x in range(35, 736, 20):
                cv2.rectangle(value, (x - 3, y - 3), (x + 3, y + 3), 35, -1)

        holes = calibrate_terminal_holes(value, {})

        np.testing.assert_allclose(holes["a1"], [35, 108], atol=1)
        np.testing.assert_allclose(holes["j30"], [735, 344], atol=1)

    def test_calibrates_reversed_rail_colors_and_grouped_columns(self):
        image = np.full((460, 800, 3), 225, dtype=np.uint8)
        for row, color in ((10, (20, 120, 235)), (73, (235, 20, 25)),
                           (382, (20, 120, 235)), (444, (235, 20, 25))):
            cv2.line(image, (40, row), (748, row), color, 3)
        for slot in range(29):
            if slot in (5, 11, 17, 23):
                continue
            x = round(52 + slot * 24.6)
            for y in (31, 52, 403, 423):
                cv2.rectangle(image, (x - 3, y - 3), (x + 3, y + 3), (40, 40, 40), -1)

        holes = calibrate_rail_holes(cv2.cvtColor(image, cv2.COLOR_RGB2HSV))

        np.testing.assert_allclose(holes["top+29"], [716, 52], atol=1)
        np.testing.assert_allclose(holes["bottom+29"], [716, 423], atol=1)
        np.testing.assert_allclose(holes["top-30"], [741, 31], atol=1)
        np.testing.assert_allclose(holes["bottom-30"], [741, 403], atol=1)
        self.assertNotIn("top+7", holes)

    def test_wide_board_snaps_jumpers_to_rails_and_finds_a_dip(self):
        image = np.full((460, 800, 3), 225, dtype=np.uint8)
        columns = np.arange(42, 770, 12)
        for y, color in ((382, (20, 120, 235)), (444, (235, 20, 25))):
            cv2.line(image, (24, y), (775, y), color, 3)
        for y in (110, 132, 154, 176, 198, 262, 284, 306, 328, 350, 403, 423):
            for x in columns:
                cv2.rectangle(image, (x - 3, y - 3), (x + 3, y + 3), (40, 40, 40), -1)
        cv2.line(image, (78, 350), (78, 403), (235, 20, 25), 7)
        cv2.rectangle(image, (180, 209), (330, 244), (32, 32, 32), -1)

        photo = Image.fromarray(image)
        wires = detect_wires(photo, [], (columns, 0.0))
        self.assertIn({"j4", "bottom-4"}, [{wire["fromHole"], wire["toHole"]} for wire in wires])
        self.assertEqual([item.label for item in detect_dip_packages(photo, 12)], ["integrated circuit"])

    def test_uses_rail_marks_when_board_outline_blends_into_background(self):
        image = np.full((240, 400, 3), 225, dtype=np.uint8)
        cv2.line(image, (49, 55), (350, 55), (235, 20, 25), 3)
        cv2.line(image, (49, 185), (350, 185), (20, 120, 235), 3)

        corners = detect_board_corners(image, (40, 40, 360, 200))

        np.testing.assert_allclose(corners, [[40, 40], [360, 40], [360, 200], [40, 200]], atol=2)

    def test_traces_a_bent_jumper_and_ignores_printed_rails(self):
        image = np.full((460, 800, 3), 225, dtype=np.uint8)
        for y in (28, 422):
            cv2.line(image, (25, y), (775, y + 7), (230, 20, 30), 4)
        self.assertEqual(detect_wires(Image.fromarray(image), []), [])

        cv2.polylines(image, [np.array([[180, 170], [180, 250], [330, 250]])], False, (20, 70, 240), 8)
        wires = detect_wires(Image.fromarray(image), [])

        self.assertEqual(len(wires), 1)
        self.assertEqual(wires[0]["color"], "#1446f0")
        endpoints = sorted((point["x"], point["y"]) for point in (wires[0]["from"], wires[0]["to"]))
        np.testing.assert_allclose(
            endpoints,
            [(180 / 799 - 0.5, 170 / 459 - 0.5), (330 / 799 - 0.5, 250 / 459 - 0.5)],
            atol=0.013,
        )
        self.assertTrue(wires[0]["via"])

    def test_preserves_jumpers_crossing_a_printed_rail_with_six_hole_groups(self):
        image = np.full((460, 800, 3), 225, dtype=np.uint8)
        red = (230, 20, 30)
        for y, color in ((10, (20, 120, 235)), (73, red)):
            cv2.line(image, (25, y), (775, y), color, 4)
        for slot in range(34):
            if slot in (6, 13, 20, 27):
                continue
            x = 42 + slot * 21
            for y in (31, 52):
                cv2.rectangle(image, (x - 3, y - 3), (x + 3, y + 3), (40, 40, 40), -1)
        for x in (42, 63):
            cv2.line(image, (x, 52), (x, 105), red, 8)

        wires = detect_wires(Image.fromarray(image), [])

        self.assertEqual(len(wires), 2)
        self.assertEqual(
            {wire["fromHole"] or wire["toHole"] for wire in wires},
            {"top+1", "top+2"},
        )

    def test_red_jumper_keeps_less_saturated_ends(self):
        image = np.full((460, 800, 3), 225, dtype=np.uint8)
        cv2.line(image, (100, 190), (100, 135), (143, 93, 99), 8)
        cv2.line(image, (100, 135), (235, 135), (170, 55, 65), 8)
        cv2.line(image, (235, 135), (235, 190), (143, 93, 99), 8)
        wires = detect_wires(Image.fromarray(image), [])
        self.assertEqual(len(wires), 1)
        self.assertGreater(min(wires[0]["from"]["y"], wires[0]["to"]["y"]), 0.40 - 0.5)

    def test_recognizes_one_header_from_its_row_of_contacts(self):
        image = np.full((100, 240, 3), 225, dtype=np.uint8)
        image[40:60, 50:170] = (35, 35, 35)
        for x in range(57, 170, 20):
            image[45:50, x:x + 5] = (220, 180, 90)

        headers = detect_pin_headers(Image.fromarray(image))
        self.assertEqual([(item.label, item.box) for item in headers], [
            ("pin header", (50, 40, 170, 60)),
        ])
        self.assertEqual(detect_wires(Image.fromarray(image), headers), [])
        image[40:60, 50:170] = (35, 35, 35)
        self.assertEqual(detect_pin_headers(Image.fromarray(image)), [])

    def test_rejects_rail_length_resistor_but_keeps_small_one(self):
        self.assertTrue(is_rail_sized_resistor(Detection("resistor", 0.3, (10, 50, 790, 70)), 800, 460))
        self.assertFalse(is_rail_sized_resistor(Detection("resistor", 0.3, (10, 50, 90, 70)), 800, 460))

    def test_rejects_a_component_detection_covering_the_board(self):
        corners = np.array([[40, 206], [291, 154], [526, 322], [235, 408]], dtype=np.float32)

        self.assertTrue(is_board_sized(Detection("resistor", 0.25, (38, 81, 532, 409)), corners))
        self.assertFalse(is_board_sized(Detection("resistor", 0.25, (248, 283, 277, 303)), corners))

    def test_suppresses_a_component_at_a_detected_jumper_but_keeps_neighbors(self):
        false_resistor = Detection("resistor", 0.25, (20, 12, 39, 30))
        led = Detection("led", 0.8, (37, 22, 59, 45))
        jumper = Detection("wire", 0.6, (18, 10, 40, 31))

        self.assertEqual(merge_detail_detections([false_resistor, led], [jumper]), [led])

    def test_rectifies_an_oblique_board_and_preserves_component_anchor(self):
        image = np.zeros((220, 320, 3), dtype=np.uint8)
        corners = np.array([[70, 20], [280, 70], [250, 195], [20, 125]], dtype=np.float32)
        rectified, transform = rectify_board(image, corners, 2)
        candidate = Detection("led", 0.9, (105, 68, 135, 92))

        x, y = box_keypoints(transform_detection(candidate, transform).box)["centro"]
        expected = project_points(corners, {"center": [120, 80]}, 400, 200)["center"]
        np.testing.assert_allclose(
            [x / (rectified.width - 1) - 0.5, y / (rectified.height - 1) - 0.5],
            [expected["x"] / 400, expected["y"] / 200],
            atol=0.0001,
        )

    def test_rejects_wire_before_resistor_color_heuristic(self):
        hsv = np.full((200, 200, 3), (20, 180, 180), dtype=np.uint8)
        hsv[44:56, 55:59, 2] = 60
        self.assertIsNone(detail_label("jumper wire", hsv, (40, 40, 80, 60), 0.8, 0.22))

    def test_keeps_chip_and_switch_that_fill_a_detail_crop(self):
        hsv = np.zeros((100, 100, 3), dtype=np.uint8)
        box = (20, 20, 80, 60)
        self.assertEqual(detail_label("microchip", hsv, box, 0.3, 0.22), "integrated circuit")
        hsv[:, :, 1] = 200
        self.assertEqual(detail_label("dip switch", hsv, box, 0.42, 0.22), "switch")

    def test_weak_switch_prediction_on_a_short_red_jumper_is_rejected(self):
        hsv = np.full((266, 464, 3), (0, 210, 200), dtype=np.uint8)
        self.assertIsNone(detail_label("dip switch", hsv, (330, 39, 367, 113), 0.221, 0.22))

    def test_keeps_neighboring_resistors_with_overlapping_boxes(self):
        first = Detection("resistor", 0.8, (0, 0, 30, 35))
        second = Detection("resistor", 0.4, (13, 0, 43, 35))
        duplicate = Detection("resistor", 0.3, (14, 0, 44, 35))

        self.assertEqual(merge_detail_detections([first], [second, duplicate]), [first, second])

    def test_finds_board_corners_against_a_similar_background(self):
        image = np.full((200, 300, 3), 230, dtype=np.uint8)
        image[45:155, 55:245] = 222

        corners = detect_board_corners(image, (55, 45, 245, 155))

        np.testing.assert_allclose(corners, [[55, 45], [244, 45], [244, 154], [55, 154]], atol=2)

    def test_orders_skewed_board_corners(self):
        points = np.array([[90, 60], [20, 15], [110, 125], [15, 100]], dtype=np.float32)

        ordered = order_corners(points)

        np.testing.assert_array_equal(
            ordered,
            np.array([[20, 15], [90, 60], [110, 125], [15, 100]], dtype=np.float32),
        )

    def test_finds_cream_board_with_same_brightness_as_background(self):
        image = np.full((240, 320, 3), 225, dtype=np.uint8)
        expected = np.array([[38, 70], [182, 42], [282, 140], [126, 199]], dtype=np.int32)
        cv2.fillConvexPoly(image, expected, (232, 226, 200))

        corners = detect_board_corners(image, (38, 42, 283, 200))

        np.testing.assert_allclose(corners, expected, atol=5)

    def test_maps_component_center_and_corners_to_board_units(self):
        board = np.array([[0, 0], [100, 0], [100, 50], [0, 50]], dtype=np.float32)
        points = box_keypoints((25, 10, 75, 40))

        mapped = project_points(board, points, 400, 200)

        self.assertEqual(mapped["P1"], {"x": -100.0, "y": -60.0})
        self.assertEqual(mapped["P3"], {"x": 100.0, "y": 60.0})
        self.assertEqual(mapped["centro"], {"x": 0.0, "y": 0.0})

    def test_resistor_group_requires_two_distinct_detections(self):
        group = Detection("resistor", 0.34, (0, 0, 100, 120))
        left = Detection("resistor", 0.16, (4, 10, 47, 105))
        duplicate = Detection("resistor", 0.15, (5, 11, 48, 106))
        right = Detection("resistor", 0.16, (51, 10, 96, 105))

        self.assertFalse(is_resistor_group(group, [group, left, duplicate]))
        self.assertTrue(is_resistor_group(group, [group, left, duplicate, right]))
        self.assertEqual(remove_duplicate_boxes([left, duplicate, right]), [left, right])

    def test_overlapping_component_labels_count_once(self):
        chip = Detection("integrated circuit", 0.76, (10, 10, 100, 40))
        transistor = Detection("transistor", 0.25, (11, 11, 99, 39))
        self.assertEqual(remove_duplicate_boxes([chip, transistor]), [chip])

    def test_merges_tiles_without_counting_the_same_part_twice(self):
        first = Detection("resistor", 0.35, (10, 10, 25, 45))
        cropped_first = Detection("capacitor", 0.4, (11, 10, 24, 25))
        second = Detection("resistor", 0.30, (28, 10, 43, 45))
        duplicate_second = Detection("resistor", 0.28, (29, 11, 44, 46))

        self.assertEqual(
            merge_detail_detections([first], [cropped_first, second, duplicate_second]),
            [first, second],
        )


if __name__ == "__main__":
    unittest.main()
