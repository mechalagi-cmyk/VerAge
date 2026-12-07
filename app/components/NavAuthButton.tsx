"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";

export default function NavAuthButton() {
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let active = true;

    async function check() {
      const { data } = await supabase.auth.getUser();
      if (!active || !data.user) return;

      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", data.user.id)
        .maybeSingle();

      if (!active) return;
      setTarget(profile?.role === "government" ? "/government" : "/merchant");
    }

    check();
    return () => {
      active = false;
    };
  }, []);

  return (
    <a href={target || "/login"} className="nav-button">
      {target ? "Dashboard" : "Login"}
    </a>
  );
}
