import { Compass, Sparkles } from "lucide-react";
import Header from "@/components/Header";
import CareerQuiz from "@/components/CareerQuiz";

export default function OrientationPage() {
  return (
    <>
      <Header />
      <main className="orientation-page">
        <section className="orientation-intro">
          <div>
            <span className="eyebrow">КАРИЕРЕН ОРИЕНТИР</span>
            <h1>Открий посоката, която <span>ти пасва.</span></h1>
            <p>Отговори на три кратки въпроса за интересите си и виж подходящ профил или специалности.</p>
            <div className="orientation-points">
              <span><Compass size={17} /> 3 кратки въпроса</span>
              <span><Sparkles size={17} /> Без лични данни</span>
            </div>
          </div>
        </section>
        <CareerQuiz />
      </main>
    </>
  );
}
