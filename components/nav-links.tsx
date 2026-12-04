"use client";

import { Fragment } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { activeHref } from "@/lib/nav";

export type NavLink = { label: string; href: string; badge?: number };
export type NavGroup = { name: string; items: NavLink[] };

const linkBase = "inline-flex min-h-11 flex-none items-center rounded-md px-3 whitespace-nowrap";
const activeClass = "bg-blue-50 font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-200";
const idleClass = "font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800";

/** 主選單的連結，標示目前所在的頁面；每個連結之間以分隔線隔開。 */
export function NavLinks({ groups }: { groups: NavGroup[] }) {
  const pathname = usePathname();
  const items = groups.flatMap((group) => group.items);
  const active = activeHref(pathname, items.map((item) => item.href));

  return (
    <>
      {items.map((item, index) => (
        <Fragment key={item.href}>
          {index > 0 && <span aria-hidden="true" className="mx-1 my-2 w-px flex-none self-stretch bg-zinc-300 dark:bg-zinc-700" />}
          <Link
            href={item.href}
            aria-current={item.href === active ? "page" : undefined}
            className={`${linkBase} ${item.href === active ? activeClass : idleClass}`}
          >
            {item.label}
            {item.badge !== undefined && item.badge > 0 && (
              <span className="ml-1 rounded-full bg-red-600 px-1.5 text-xs text-white" aria-label={`${item.badge} 則未讀`}>
                {item.badge}
              </span>
            )}
          </Link>
        </Fragment>
      ))}
    </>
  );
}
