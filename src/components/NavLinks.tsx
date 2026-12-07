"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { IconCalendar, IconChart, IconClipboard, IconCoins, IconHome, IconIdCard, IconPen, IconPeople, IconUpload, IconUsers, IconWeek, IconClock, IconMore, IconSettings, IconChat, IconBriefcase, IconLogout } from "./Icons";

const ICONS = { chart: IconChart, calendar: IconCalendar, upload: IconUpload, users: IconUsers, clipboard: IconClipboard, people: IconPeople, coins: IconCoins, home: IconHome, idcard: IconIdCard, pen: IconPen, week: IconWeek, clock: IconClock, settings: IconSettings, chat: IconChat, briefcase: IconBriefcase };

/** Menu icons (CHRIS Nov 28, v0.106.9: soft duotone, replacing the v0.90.1 emoji): one per hub, same on the side menu and the phone bar. */
const HUB_ICON: Record<string, (typeof ICONS)[keyof typeof ICONS]> = {
  home: IconHome, business: IconBriefcase, clinic: IconClipboard, sales: IconChart, chat: IconChat, bookings: IconCalendar,
  time: IconClock, team: IconWeek, pay: IconCoins, people: IconPeople, settings: IconSettings,
};
const HubIcon = ({ hub, size }: { hub: Hub; size?: number }) => {
  const Icon = HUB_ICON[hub.key] ?? ICONS[hub.icon];
  return <Icon size={size} />;
};

/** One page inside a hub (shown as a tab across the top of the page). */
export type HubTab = { href: string; label: string; badge?: number };
/** A menu item: a group of related pages (v0.48: Home, Time clock, Sales, Clinic, Team, Pay, People, Settings; v0.49 adds Chat). */
export type Hub = { key: string; label: string; short: string; icon: keyof typeof ICONS; tabs: HubTab[] };

const matches = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

/** The hub and tab the current page belongs to: the longest matching tab link wins (/services/prices over /services). */
export function activeOf(hubs: Hub[], path: string): { hub: string | null; tab: string | null } {
  let best: { hub: string; tab: string; len: number } | null = null;
  for (const h of hubs) for (const t of h.tabs) {
    if (matches(path, t.href) && (!best || t.href.length > best.len)) best = { hub: h.key, tab: t.href, len: t.href.length };
  }
  return { hub: best?.hub ?? null, tab: best?.tab ?? null };
}
const badgeOf = (h: Hub) => h.tabs.reduce((n, t) => n + (t.badge ?? 0), 0);

// Phone bottom bar (CHRIS Nov 27, v0.89.1): the first hubs in menu order (lib/hubs sets it per person: management gets
// Home, Business, Clinic, Sales; other staff Home, Clinic, Chat, Time clock); the rest go under More.
const PHONE_SLOTS = 5;

export function NavLinks({ hubs, variant, tree }: { hubs: Hub[]; variant: "side" | "tabs"; tree?: boolean }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  const { hub: active } = activeOf(hubs, path);

  const link = (h: Hub, short: boolean) => {
    const on = h.key === active;
    const badge = badgeOf(h);
    return (
      <Link key={h.key} href={h.tabs[0].href} className={on ? "active" : undefined} aria-current={on ? "page" : undefined}>
        <HubIcon hub={h} />
        <span>{short ? h.short : h.label}</span>
        {badge ? <span className="nav-badge" aria-label={`${badge} waiting`}>{badge}</span> : null}
      </Link>
    );
  };

  // v1.11.0 (owners, CHRIS Dec 7): the menu opens over the page from the Menu button, so it lists every page under its
  // item; any page is one tap away from anywhere (e.g. "My page" from the Founder dashboard).
  if (variant === "side" && tree) {
    const { tab: current } = activeOf(hubs, path);
    return (
      <nav className="side-nav side-tree" aria-label="Main">
        {hubs.map((h) => (
          <div key={h.key} className="side-hub">
            {link(h, false)}
            {h.tabs.length > 1 && (
              <ul>
                {h.tabs.map((t) => (
                  <li key={t.href}>
                    <Link href={t.href} className={t.href === current ? "on" : undefined} aria-current={t.href === current ? "page" : undefined}>
                      {t.label}{t.badge ? <span className="tab-badge">{t.badge}</span> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </nav>
    );
  }
  if (variant === "side") return <nav className="side-nav" aria-label="Main">{hubs.map((h) => link(h, false))}</nav>;

  // UX-13 (Nov 30): Sign out lives at the bottom of More on phones (it used to sit in the top bar beside everyday
  // buttons), so there is always a More button.
  const fitsAll = hubs.length < PHONE_SLOTS;
  const shown = fitsAll ? hubs : hubs.slice(0, PHONE_SLOTS - 1);
  const hidden = fitsAll ? [] : hubs.slice(PHONE_SLOTS - 1);
  const moreOn = hidden.some((h) => h.key === active);
  const moreBadge = hidden.reduce((n, h) => n + badgeOf(h), 0);
  return (
    <>
      {more && (
        <div className="more-sheet" role="menu">
          {hidden.map((h) => link(h, false))}
          <form action="/auth/signout" method="post" className="more-signout">
            <button type="submit" role="menuitem"><IconLogout />Sign out</button>
          </form>
        </div>
      )}
      <nav className="tab-nav" aria-label="Main">
        {shown.map((h) => link(h, true))}
        {(
          <button type="button" className={`tab-more${moreOn || more ? " active" : ""}`} aria-expanded={more} onClick={() => setMore((v) => !v)}>
            <IconMore />
            <span>More</span>
            {moreBadge ? <span className="nav-badge" aria-label={`${moreBadge} waiting`}>{moreBadge}</span> : null}
          </button>
        )}
      </nav>
    </>
  );
}

/** Tabs across the top of the page for the pages in the current hub (hidden when the hub has one page). */
export function HubTabs({ hubs, inline }: { hubs: Hub[]; inline?: boolean }) {
  const path = usePathname();
  const { hub, tab } = activeOf(hubs, path);
  const h = hubs.find((x) => x.key === hub);
  // v1.11.0: inside the owner bar, the section's name shows even when it has one page.
  if (inline) {
    if (!h) return null;
    return (
      <div className="ow-hub">
        <span className="ow-hub-name">{h.label}</span>
        {h.tabs.length > 1 && (
          <nav className="segmented hub-tabs" aria-label={h.label}>
            {h.tabs.map((t) => (
              <Link key={t.href} href={t.href} className={t.href === tab ? "on" : undefined} aria-current={t.href === tab ? "page" : undefined}>
                {t.label}
                {t.badge ? <span className="tab-badge">{t.badge}</span> : null}
              </Link>
            ))}
          </nav>
        )}
      </div>
    );
  }
  if (!h || h.tabs.length < 2) return null;
  return (
    <div className="hub-bar">
      <nav className="segmented hub-tabs" aria-label={h.label}>
        {h.tabs.map((t) => (
          <Link key={t.href} href={t.href} className={t.href === tab ? "on" : undefined} aria-current={t.href === tab ? "page" : undefined}>
            {t.label}
            {t.badge ? <span className="tab-badge">{t.badge}</span> : null}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** View as (CHRIS Nov 26): the side menu exactly as the viewed person sees it, with each item's tabs listed under it.
 *  Read only: the items aren't links, so nothing opens as you by mistake. */
export function StaticMenu({ hubs, title }: { hubs: Hub[]; title: string }) {
  return (
    <nav className="side-nav static-menu" aria-label={title}>
      <span className="static-menu-title">{title}</span>
      {hubs.map((h) => {
        return (
          <div key={h.key} className="static-hub">
            <span className="static-hub-row"><HubIcon hub={h} size={18} /><span>{h.label}</span></span>
            {h.tabs.length > 1 && <ul>{h.tabs.map((t) => <li key={t.href}>{t.label}</li>)}</ul>}
          </div>
        );
      })}
    </nav>
  );
}
