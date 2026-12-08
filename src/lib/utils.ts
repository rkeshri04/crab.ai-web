import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const formatTime = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
};

export const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "ja", label: "Japanese" },
];

/** What a new recording starts on until the user chooses otherwise (profiles.default_language). */
export const DEFAULT_LANGUAGE = "en";

export const getLanguageLabel = (code: string) => {
    const languages: Record<string, string> = {
      en: "English",
      es: "Spanish",
      fr: "French",
      de: "German",
      ja: "Japanese",
    };
    return languages[code] || code;
};

export function getUserName(_user: unknown, profile: { displayName?: string } | null) {
  return profile?.displayName || "User";
}

export function getUserInitials(user: unknown, profile: { displayName?: string } | null) {
  const name = getUserName(user, profile);
  // By character, not by UTF-16 unit, so a name that starts with an emoji isn't cut in half.
  const words = name.split(/\s+/).filter(Boolean).slice(0, 2);
  return words.map((word) => Array.from(word)[0]).join("").toUpperCase();
}

export const getUserAvatar = (_user: unknown, profile: { profilePic?: string } | null) => {
  return profile?.profilePic;
};
