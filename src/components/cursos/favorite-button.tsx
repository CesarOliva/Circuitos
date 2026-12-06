import { saveCourseFavorite } from "@/app/cursos/favorite-actions";

export function FavoriteButton({ subject, course, favorite }: {
  subject: string;
  course: string;
  favorite: boolean;
}) {
  return (
    <form action={saveCourseFavorite.bind(null, subject, course, !favorite)}>
      <button className="course-favorite-button" type="submit" aria-pressed={favorite}>
        {favorite ? "Quitar de favoritos" : "Guardar en favoritos"}
      </button>
    </form>
  );
}
