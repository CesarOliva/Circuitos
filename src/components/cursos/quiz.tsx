"use client";

import Link from "next/link";
import { useActionState, type CSSProperties } from "react";
import { submitLessonAnswer } from "@/app/cursos/progress-actions";
import type { Quiz as QuizData } from "@/content";

// Pregunta de opción múltiple: al elegir se marca la respuesta y se muestra por qué es correcta.
export function Quiz({ quiz, courseSlug, lessonSlug, signedIn, completed }: {
  quiz: QuizData;
  courseSlug: string;
  lessonSlug: string;
  signedIn: boolean;
  completed: boolean;
}) {
  const [result, action, pending] = useActionState(submitLessonAnswer, null);
  const selected = result?.selected ?? null;
  const answered = selected !== null;
  const correct = selected === quiz.answer;
  const saved = completed || result?.saved;

  function stateOf(index: number) {
    if (!answered) return undefined;
    if (index === quiz.answer) return "correct";
    if (index === selected) return "wrong";
    return undefined;
  }

  return (
    <section className="quiz" aria-labelledby="quiz-title">
      <header className="quiz-heading">
        <div>
          <p className="quiz-kicker">Hora de practicar</p>
          <h2 id="quiz-title">Comprueba lo aprendido</h2>
        </div>
        <p className="quiz-score" aria-label={`${correct ? 1 : 0} de 1 aciertos`}>
          <strong>{correct ? 1 : 0}</strong><span>/ 1 aciertos</span>
        </p>
      </header>
      <div className="quiz-question">
        <p className="quiz-kicker">Reto 01 / 01</p>
        <p>{quiz.question}</p>
      </div>
      <form className="quiz-answer-form" action={action}>
        <input type="hidden" name="curso" value={courseSlug} />
        <input type="hidden" name="leccion" value={lessonSlug} />
        <ol className="quiz-options">
          {quiz.options.map((option, index) => (
            <li key={index} style={{ "--i": index + 2 } as CSSProperties}>
              <button
                type="submit"
                name="respuesta"
                value={index}
                className="quiz-option"
                data-state={stateOf(index)}
                disabled={answered || pending}
              >
                <span className="quiz-option-index" aria-hidden="true">{String.fromCharCode(65 + index)}</span>
                <span>{option}</span>
              </button>
            </li>
          ))}
        </ol>
        {pending && <p role="status">Comprobando respuesta…</p>}
        {answered && (
          <p className="quiz-feedback" data-state={correct ? "correct" : "wrong"} role="status">
            {correct ? "¡Correcto! " : "Casi. "}
            {quiz.explanation}
          </p>
        )}
        {answered && !correct && (
          <button type="submit" name="respuesta" value="reiniciar" className="quiz-retry" disabled={pending}>
            Intentar de nuevo
          </button>
        )}
        {result?.error && !pending && <p className="quiz-feedback" data-state="wrong" role="alert">{result.error}</p>}
        {result?.error && correct && !saved && (
          <button type="submit" name="respuesta" value={quiz.answer} className="quiz-retry" disabled={pending}>
            Volver a guardar
          </button>
        )}
        {saved && <p className="lesson-completion-status" role="status">Lección completada</p>}
        {!saved && (result?.needsLogin || !signedIn) && (
          <Link className="lesson-completion-login" href="/iniciar-sesion">Inicia sesión para guardar tu avance</Link>
        )}
      </form>
    </section>
  );
}
