import { useRef } from "react";
import { ChartNoAxesColumn, ChevronsUpDown, LogOut, Settings } from "lucide-react";
import { AppLink, pendingPulse } from "@/components/layout/AppLink";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface AccountMenuProps {
  name: string;
  initials: string;
  avatar?: string;
  /** /settings is open. */
  settingsActive: boolean;
  /** Called when Settings is followed. */
  onNavigate?: () => void;
  /** Opens the Usage dialog; closing it returns the focus to `focusAfter`. */
  onUsage: (focusAfter: HTMLElement | null) => void;
  onSignOut: () => void;
}

/** The signed-in user at the foot of the sidebar: opens a menu with Settings, Usage and Sign out. */
export function AccountMenu({ name, initials, avatar, settingsActive, onNavigate, onUsage, onSignOut }: AccountMenuProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const openedDialog = useRef(false);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          ref={trigger}
          type="button"
          aria-label={`Account: ${name}`}
          className={cn(
            "flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[state=open]:bg-sidebar-accent",
            settingsActive && "bg-sidebar-accent",
          )}
        >
          <Avatar className="h-10 w-10">
            {/* No referrer: Google's picture host sometimes refuses images requested from other sites, which leaves the initials until a reload. */}
            <AvatarImage src={avatar} referrerPolicy="no-referrer" />
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          <span className="flex-1 min-w-0 truncate text-sm font-medium text-foreground">{name}</span>
          <ChevronsUpDown aria-hidden className="w-4 h-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        className="w-[var(--radix-dropdown-menu-trigger-width)]"
        // The dialog that was just opened takes the focus; the menu mustn't take it back.
        onCloseAutoFocus={(event) => {
          if (openedDialog.current) event.preventDefault();
          openedDialog.current = false;
        }}
      >
        <DropdownMenuItem asChild className={pendingPulse}>
          <AppLink href="/settings" aria-current={settingsActive ? "page" : undefined} onNavigate={onNavigate}>
            <Settings aria-hidden />
            Settings
          </AppLink>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            openedDialog.current = true;
            onUsage(trigger.current);
          }}
        >
          <ChartNoAxesColumn aria-hidden />
          Usage
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onSignOut}>
          <LogOut aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
