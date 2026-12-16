import { Outlet, useLocation } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { TopBar } from "./TopBar";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./navigation.css";

export function MainLayout() {
  const { pathname } = useLocation();
  const hosted = import.meta.env.MODE === "embedded" && window.self !== window.top;
  const content =
    pathname === "/simulator" || pathname === "/replay" || pathname === "/" ? "" : "lab-content";
  return (
    <MotionConfig reducedMotion="user">
      <div className="lab-shell">
        {!hosted && <TopBar key={pathname} />}
        <main className={content}>
          <Outlet />
        </main>
      </div>
    </MotionConfig>
  );
}

export default MainLayout;
