import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { KnowledgeCheck, ModuleQuiz } from "@/lib/types";
import type { QuizResult } from "@/hooks/use-progress";
import { KnowledgeCheckCard, ModuleQuizCard } from "@/pages/lesson";

const knowledgeCheck: KnowledgeCheck = {
  id: "feedback-check",
  question: "Which answer is correct?",
  options: ["The incorrect choice", "The correct choice"],
  correctAnswer: 1,
  explanation: "This explanation appears immediately after answering.",
};

const quiz: ModuleQuiz = {
  title: "Regression assessment",
  description: "Checks retry and earned-pass behavior.",
  passingScore: 100,
  questions: [
    {
      id: "question-one",
      question: "First question",
      options: ["First wrong answer", "First correct answer"],
      correctAnswer: 1,
      explanation: "First explanation.",
    },
    {
      id: "question-two",
      question: "Second question",
      options: ["Second correct answer", "Second wrong answer"],
      correctAnswer: 0,
      explanation: "Second explanation.",
    },
  ],
};

function QuizHarness() {
  const [result, setResult] = useState<QuizResult>();

  return (
    <ModuleQuizCard
      quiz={quiz}
      existingResult={result}
      onSubmit={(score, total, passingScore) => {
        setResult((previous: QuizResult | undefined) => {
          const latestPassed =
            total > 0 && (score / total) * 100 >= passingScore;
          return {
            score,
            total,
            passed: Boolean(previous?.passed) || latestPassed,
            latestPassed,
            bestScore: Math.max(previous?.bestScore ?? previous?.score ?? 0, score),
            attempts: (previous?.attempts ?? 0) + 1,
            attemptIds: previous?.attemptIds ?? [],
            lastAttemptAt: new Date().toISOString(),
          };
        });
      }}
    />
  );
}

function answerQuiz(firstAnswer: string, secondAnswer: string) {
  fireEvent.click(
    screen.getByRole("radio", { name: new RegExp(firstAnswer) }),
  );
  fireEvent.click(
    screen.getByRole("radio", { name: new RegExp(secondAnswer) }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Kirim asesmen" }));
}

describe("lesson assessment feedback", () => {
  it("shows immediate correct feedback for a knowledge check", () => {
    render(
      <KnowledgeCheckCard knowledgeCheck={knowledgeCheck} index={0} />,
    );

    fireEvent.click(
      screen.getByRole("radio", { name: /The correct choice/ }),
    );

    expect(screen.getByText("Benar.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "This explanation appears immediately after answering.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Jawaban benar:/)).not.toBeInTheDocument();
  });

  it("shows immediate correction and explanation for an incorrect answer", () => {
    render(
      <KnowledgeCheckCard knowledgeCheck={knowledgeCheck} index={0} />,
    );

    fireEvent.click(
      screen.getByRole("radio", { name: /The incorrect choice/ }),
    );

    expect(screen.getByText("Belum tepat.")).toBeInTheDocument();
    expect(
      screen.getByText("Jawaban benar: The correct choice."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "This explanation appears immediately after answering.",
      ),
    ).toBeInTheDocument();
  });

  it("covers failure, retry, passing, and a failed practice retry without revoking the pass", () => {
    render(<QuizHarness />);

    answerQuiz("First wrong answer", "Second correct answer");

    expect(screen.getByText("Skor Anda 50%")).toBeInTheDocument();
    expect(screen.getByText("Coba lagi")).toBeInTheDocument();
    expect(screen.getByText(/Percobaan 1/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ulangi kuis" }));
    answerQuiz("First correct answer", "Second correct answer");

    expect(screen.getByText("Asesmen lulus — 100%")).toBeInTheDocument();
    expect(screen.getByText("Lulus")).toBeInTheDocument();
    expect(screen.getByText(/Percobaan 2/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ulangi kuis" }));
    answerQuiz("First wrong answer", "Second wrong answer");

    expect(screen.getByText("Percobaan latihan — 0%")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Anda sudah lulus modul ini. Skor latihan ini tidak mengubah status penyelesaian Anda.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Lulus")).toBeInTheDocument();
    expect(screen.getByText(/Percobaan 3/)).toBeInTheDocument();
  });
});