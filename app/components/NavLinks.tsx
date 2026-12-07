"use client";

import { useEffect, useState } from "react";

const links = [
  { id: "about", label: "About" },
  { id: "system", label: "Our System" },
  { id: "portal", label: "Portal" },
];

export default function NavLinks() {
  const [active, setActive] = useState("");

  useEffect(() => {
    function updateActive() {
      // line just below the pinned navbar
      const line = 78 + 80;
      let current = "";

      for (const link of links) {
        const el = document.getElementById(link.id);
        if (el && el.getBoundingClientRect().top <= line) {
          current = link.id;
        }
      }

      // bottom of page: highlight the last section
      if (
        window.innerHeight + window.scrollY >=
        document.body.scrollHeight - 4
      ) {
        current = links[links.length - 1].id;
      }

      setActive(current);
    }

    updateActive();
    window.addEventListener("scroll", updateActive, { passive: true });
    window.addEventListener("resize", updateActive);

    return () => {
      window.removeEventListener("scroll", updateActive);
      window.removeEventListener("resize", updateActive);
    };
  }, []);

  return (
    <div className="nav-links">
      {links.map((link) => (
        <a
          key={link.id}
          href={`#${link.id}`}
          className={active === link.id ? "is-current" : ""}
          aria-current={active === link.id ? "true" : undefined}
        >
          {link.label}
        </a>
      ))}
    </div>
  );
}
