import Link from "next/link";
import { GraduationCap, Menu } from "lucide-react";

export default function Header() {
  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/" className="brand" aria-label="EduCore начална страница">
          <span className="brand-mark"><GraduationCap size={24} /></span>
          <span>Edu<span>Core</span></span>
        </Link>
        <nav aria-label="Основна навигация">
          <Link href="/search">Търсене</Link>
          <Link href="/search?category=uchilishta">Училища</Link>
          <Link href="/search?category=universiteti">Университети</Link>
          <Link href="/search">Области</Link>
        </nav>
        <button className="menu-button" aria-label="Отвори меню"><Menu size={22} /></button>
      </div>
    </header>
  );
}
