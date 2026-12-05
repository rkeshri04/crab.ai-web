import Image from "next/image";
import { Mic } from "lucide-react";
import appIcon from "@/app/icon.svg";

/** The app's logo and name. */
export function Brand() {
  return (
    <div className="flex items-center gap-2">
      <div className="relative w-10 h-10 flex items-center justify-center">
        <Image src={appIcon} alt="" fill priority className="object-contain" />
        <Mic className="relative w-5 h-5 text-white/100" />
      </div>
      <span className="text-xl font-bold text-foreground">Crab.ai</span>
    </div>
  );
}
