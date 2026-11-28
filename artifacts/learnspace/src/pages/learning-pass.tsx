import { Footer } from "@/components/footer";
import { LearningPass } from "@/components/learning-pass";
import { Navbar } from "@/components/navbar";

export default function LearningPassPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 pt-16">
        <LearningPass />
      </main>
      <Footer />
    </div>
  );
}