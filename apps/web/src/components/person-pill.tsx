import { cn } from "@stargrep/ui";
import { Link } from "@tanstack/react-router";
import { avatarOf } from "../lib/avatar.ts";
import { loginPage } from "../lib/stars-route.ts";

// A person as a face and a handle on the page ground, opening their stars. `className` sizes the pill's text and room.
export function PersonPill({ login, className }: { login: string; className?: string }) {
  return (
    <Link
      {...loginPage(login)}
      className={cn(
        "flex items-center gap-2 rounded-full bg-background py-1 pr-3.5 pl-1 font-sans text-meta font-semibold whitespace-nowrap transition-colors duration-120 hover:bg-accent-soft",
        className,
      )}
    >
      <img
        src={avatarOf(login, 28)}
        alt=""
        width={28}
        height={28}
        loading="lazy"
        className="size-7 shrink-0 rounded-full bg-accent-soft outline-1 -outline-offset-1 outline-image-edge"
      />
      {`@${login}`}
    </Link>
  );
}
