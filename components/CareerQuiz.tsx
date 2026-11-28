"use client";

import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  Compass,
  GraduationCap,
  RotateCcw,
  School,
  Sparkles,
} from "lucide-react";
import { useMemo, useState } from "react";

type Stage = "school" | "university";

type QuizOption = {
  value: string;
  title: string;
  description: string;
};

type Recommendation = {
  institution: string;
  institutionType: string;
  href: string;
  title: string;
  explanation: string;
  choices: string[];
  note: string;
};

const stageOptions: (QuizOption & { value: Stage })[] = [
  {
    value: "school",
    title: "Търся гимназия",
    description: "Предстои ми избор след VII клас или проучвам профилна гимназия.",
  },
  {
    value: "university",
    title: "Търся висше образование",
    description: "Кандидат-студент съм или проучвам бакалавърска специалност.",
  },
];

const schoolInterests: QuizOption[] = [
  {
    value: "mathematics",
    title: "Математика и логика",
    description: "Харесвам задачи, модели и аналитично мислене.",
  },
  {
    value: "technology",
    title: "Програмиране и технологии",
    description: "Интересувам се от компютри, софтуер и как работят системите.",
  },
  {
    value: "science",
    title: "Природни науки",
    description: "Привличат ме биология, химия, физика и изследването.",
  },
];

const universityInterests: QuizOption[] = [
  {
    value: "technology",
    title: "Технологии и инженерство",
    description: "Искам да създавам софтуер, устройства или инженерни решения.",
  },
  {
    value: "business",
    title: "Бизнес, право и управление",
    description: "Интересувам се от организации, икономика и обществено управление.",
  },
  {
    value: "people",
    title: "Хора, образование и здраве",
    description: "Искам работата ми да е свързана с подкрепа, учене или грижа за хора.",
  },
  {
    value: "environment",
    title: "Наука, среда и производство",
    description: "Вълнуват ме устойчивостта, строителството, науката и реалните процеси.",
  },
];

const schoolPriorities: QuizOption[] = [
  { value: "projects", title: "Практически проекти", description: "Най-добре уча, когато правя и тествам." },
  { value: "challenges", title: "Предизвикателни задачи", description: "Харесвам състезания и задълбочена работа." },
  { value: "experiments", title: "Откриване и експерименти", description: "Искам да наблюдавам, проверявам и задавам въпроси." },
];

const universityPriorities: QuizOption[] = [
  { value: "practice", title: "Практически опит", description: "Търся обучение, което свързва знание и реални задачи." },
  { value: "teamwork", title: "Работа с хора", description: "Важни са ми комуникацията и съвместната работа." },
  { value: "research", title: "Изследване и развитие", description: "Мотивира ме да проучвам и подобрявам решения." },
];

const schoolRecommendations: Record<string, Recommendation> = {
  mathematics: {
    institution: "Математическа гимназия „Баба Тонка“",
    institutionType: "Профилна гимназия · Русе",
    href: "/oblast/ruse/uchilishta/mg-baba-tonka",
    title: "Математически профил",
    explanation: "Интересът ти към логиката и задълбочените задачи се съчетава естествено с математическа подготовка.",
    choices: ["Математически профил"],
    note: "Профилът е посочен в официалния план-прием за VIII клас за 2026/2027 г. Провери следващия план-прием в сайта на гимназията.",
  },
  technology: {
    institution: "Математическа гимназия „Баба Тонка“",
    institutionType: "Профилна гимназия · Русе",
    href: "/oblast/ruse/uchilishta/mg-baba-tonka",
    title: "Профил „Софтуерни и хардуерни науки“",
    explanation: "Любопитството ти към компютрите и технологиите е добра отправна точка за профил с дигитална насоченост.",
    choices: ["Софтуерни и хардуерни науки"],
    note: "Профилът е посочен в официалния план-прием за VIII клас за 2026/2027 г. Провери следващия план-прием в сайта на гимназията.",
  },
  science: {
    institution: "Математическа гимназия „Баба Тонка“",
    institutionType: "Профилна гимназия · Русе",
    href: "/oblast/ruse/uchilishta/mg-baba-tonka",
    title: "Профил „Природни науки“",
    explanation: "Интересът ти към експериментите и природните процеси насочва към профил с по-силна научна основа.",
    choices: ["Природни науки"],
    note: "Профилът е посочен в официалния план-прием за VIII клас за 2026/2027 г. Провери следващия план-прием в сайта на гимназията.",
  },
};

const universityRecommendations: Record<string, Recommendation> = {
  technology: {
    institution: "Русенски университет „Ангел Кънчев“",
    institutionType: "Висше училище · Русе",
    href: "/oblast/ruse/universiteti/rusenski-universitet-angel-kanchev",
    title: "Технологична и инженерна посока",
    explanation: "Отговорите ти сочат към програми, в които решаваш технически проблеми и създаваш работещи системи.",
    choices: ["Компютърни науки", "Софтуерно инженерство", "Компютърни системи и технологии"],
    note: "Специалностите са от официалния справочник за кандидат-студенти за 2026/2027 г.; формите и условията могат да се променят.",
  },
  business: {
    institution: "Русенски университет „Ангел Кънчев“",
    institutionType: "Висше училище · Русе",
    href: "/oblast/ruse/universiteti/rusenski-universitet-angel-kanchev",
    title: "Бизнес и обществена посока",
    explanation: "Интересът ти към решения, организации и хора пасва на програми за управление, икономика и обществен сектор.",
    choices: ["Бизнес мениджмънт", "Дигитален мениджмънт и иновации", "Право"],
    note: "Специалностите са от официалния справочник за кандидат-студенти за 2026/2027 г.; формите и условията могат да се променят.",
  },
  people: {
    institution: "Русенски университет „Ангел Кънчев“",
    institutionType: "Висше училище · Русе",
    href: "/oblast/ruse/universiteti/rusenski-universitet-angel-kanchev",
    title: "Посока „Хора и грижа“",
    explanation: "Желанието ти да работиш с и за хората намира добра основа в педагогически, социални и здравни специалности.",
    choices: ["Социална педагогика", "Кинезитерапия", "Медицинска сестра"],
    note: "Специалностите са от официалния справочник за кандидат-студенти за 2026/2027 г.; формите и условията могат да се променят.",
  },
  environment: {
    institution: "Русенски университет „Ангел Кънчев“",
    institutionType: "Висше училище · Русе",
    href: "/oblast/ruse/universiteti/rusenski-universitet-angel-kanchev",
    title: "Научна и устойчива посока",
    explanation: "Твоят интерес към средата и реалните процеси се свързва с програми за строителство, биотехнологии и екология.",
    choices: ["Строително инженерство", "Биотехнологии", "Екология и техника за опазване на околната среда"],
    note: "Специалностите са от официалния справочник за кандидат-студенти за 2026/2027 г.; формите и условията могат да се променят.",
  },
};

export default function CareerQuiz() {
  const [stage, setStage] = useState<Stage | null>(null);
  const [interest, setInterest] = useState<string | null>(null);
  const [priority, setPriority] = useState<string | null>(null);

  const step = stage === null ? 1 : interest === null ? 2 : priority === null ? 3 : 4;
  const interestOptions = stage === "school" ? schoolInterests : universityInterests;
  const priorityOptions = stage === "school" ? schoolPriorities : universityPriorities;
  const recommendation = useMemo(() => {
    if (!stage || !interest) return null;
    return (stage === "school" ? schoolRecommendations : universityRecommendations)[interest];
  }, [interest, stage]);
  const selectedPriority = priorityOptions.find((option) => option.value === priority);

  const restart = () => {
    setStage(null);
    setInterest(null);
    setPriority(null);
  };

  const goBack = () => {
    if (priority) setPriority(null);
    else if (interest) setInterest(null);
    else setStage(null);
  };

  if (step === 4 && recommendation && selectedPriority) {
    return (
      <section className={`quiz-result ${stage === "school" ? "quiz-result-school" : "quiz-result-university"}`} aria-live="polite">
        <span className="quiz-kicker"><Sparkles size={15} /> Твоята посока</span>
        <p className="quiz-result-type">{recommendation.institutionType}</p>
        <h2>{recommendation.institution}</h2>
        <p className="quiz-result-intro">{recommendation.explanation}</p>
        <div className="quiz-match">
          <span>Препоръчана посока</span>
          <strong>{recommendation.title}</strong>
        </div>
        <ul className="quiz-recommendations" aria-label="Подходящи профили или специалности">
          {recommendation.choices.map((choice) => <li key={choice}><Check size={17} /> {choice}</li>)}
        </ul>
        <p className="quiz-priority">Избра да учиш чрез: <strong>{selectedPriority.title.toLocaleLowerCase("bg-BG")}</strong>.</p>
        <p className="quiz-note">{recommendation.note}</p>
        <div className="quiz-result-actions">
          <Link href={recommendation.href} className="quiz-primary-action">Виж профила <ArrowRight size={17} /></Link>
          <button type="button" className="quiz-secondary-action" onClick={restart}><RotateCcw size={16} /> Нов въпросник</button>
        </div>
      </section>
    );
  }

  const question = step === 1
    ? {
        eyebrow: "СТЪПКА 1 ОТ 3",
        title: "Къде продължаваш образованието си?",
        description: "Ще ти зададем въпроси за интересите, а не за оценки или лични данни.",
        options: stageOptions,
        icon: <Compass size={23} />,
        select: (value: string) => {
          setStage(value as Stage);
          setInterest(null);
          setPriority(null);
        },
      }
    : step === 2
      ? {
          eyebrow: "СТЪПКА 2 ОТ 3",
          title: "Кое ти е най-интересно?",
          description: "Избери темата, към която най-често се връщаш от любопитство.",
          options: interestOptions,
          icon: stage === "school" ? <School size={23} /> : <GraduationCap size={23} />,
          select: (value: string) => setInterest(value),
        }
      : {
          eyebrow: "СТЪПКА 3 ОТ 3",
          title: "Как предпочиташ да учиш?",
          description: "Този отговор прави резултата по-личен и ти помага да формулираш какво търсиш.",
          options: priorityOptions,
          icon: <Sparkles size={23} />,
          select: (value: string) => setPriority(value),
        };

  return (
    <section className="quiz-card">
      <div className="quiz-progress" aria-label={`Стъпка ${step} от 3`}>
        {[1, 2, 3].map((number) => <span key={number} className={number <= step ? "is-active" : ""}>{number}</span>)}
      </div>
      <div className="quiz-question-icon">{question.icon}</div>
      <span className="eyebrow">{question.eyebrow}</span>
      <h2>{question.title}</h2>
      <p>{question.description}</p>
      <div className="quiz-options">
        {question.options.map((option) => (
          <button type="button" className="quiz-option" key={option.value} onClick={() => question.select(option.value)}>
            <span><strong>{option.title}</strong><small>{option.description}</small></span>
            <ArrowRight size={18} />
          </button>
        ))}
      </div>
      {step > 1 && <button type="button" className="quiz-back" onClick={goBack}><ChevronLeft size={17} /> Назад</button>}
    </section>
  );
}
