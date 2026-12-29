import { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { Menu, Settings2, X } from "lucide-react";
import { useHealth, useVersion } from "../../services/cgemApi";

const sections = [
  ["/", "Overview"],
  ["/simulator", "Flight lab"],
  ["/replay", "Replay"],
  ["/dashboard", "Dashboard"],
  ["/prediction", "Prediction"],
  ["/batch", "Batch"],
  ["/analysis", "Analysis"],
  ["/about", "About"],
];

export function TopBar() {
  const health = useHealth();
  const version = useVersion();
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && !header.current?.contains(event.target)) {
        setExpanded(false);
      }
    };
    const desktop = window.matchMedia("(min-width: 991px)");
    const collapse = () => setExpanded(false);
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    desktop.addEventListener("change", collapse);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
      desktop.removeEventListener("change", collapse);
    };
  }, [expanded]);
  const state = health.isPending
    ? "Connecting"
    : health.isError
      ? "Offline"
      : health.data?.status === "ok"
        ? "Online"
        : "Degraded";
  return (
    <header
      ref={header}
      className="lab-header"
      onKeyDown={(event) => {
        if (expanded && event.key === "Escape") {
          setExpanded(false);
          toggle.current?.focus();
        }
      }}
    >
      <Link to="/" onClick={() => setExpanded(false)} className="lab-brand" aria-label="CGEM home">
        <img src={import.meta.env.BASE_URL + "cgem.svg"} alt="" width="37" height="37" />
        CGEM
      </Link>
      <button
        className="lab-menu"
        ref={toggle}
        aria-label="Toggle navigation"
        aria-expanded={expanded}
        aria-controls="main-links"
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <X /> : <Menu />}
      </button>
      <nav
        id="main-links"
        aria-label="Application navigation"
        data-visible={expanded}
      >
        {sections.map(([to, label]) => (
          <NavLink key={to} to={to} end onClick={() => setExpanded(false)}>
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="lab-system">
        <button
          data-state={state}
          title="Refresh API status"
          aria-busy={health.isFetching || version.isFetching}
          onClick={() => {
            void health.refetch();
            void version.refetch();
          }}
        >
          <i />
          API {state}
          {version.data && state === "Online" && (
            <span>v{version.data.package_version}</span>
          )}
        </button>
        <NavLink to="/settings" aria-label="Settings" title="Settings">
          <Settings2 size={19} />
        </NavLink>
      </div>
    </header>
  );
}
export default TopBar;
