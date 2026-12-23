import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Terms of Service · Crab.ai" };

// Placeholder template: replace with reviewed legal text before launch.
const SECTIONS: LegalSection[] = [
  {
    id: "acceptance",
    title: "Acceptance of terms",
    body: [
      "By creating an account or using Crab.ai (the \"Service\"), you agree to these Terms of Service. If you do not agree, do not use the Service.",
    ],
  },
  {
    id: "accounts",
    title: "Your account",
    body: [
      "You must provide accurate information when you register and keep your login credentials secure. You are responsible for all activity under your account.",
      "You must be at least 13 years old, or the minimum age required in your country, to use the Service.",
    ],
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: [
      "You agree not to:",
      [
        "Record people without the consent required by the laws where you are recording.",
        "Upload or record content you do not have the right to use.",
        "Attempt to access other users' data or disrupt the Service.",
        "Use the Service for any unlawful purpose.",
      ],
      "Many institutions have their own rules about recording lectures. You are responsible for following them.",
    ],
  },
  {
    id: "your-content",
    title: "Your content",
    body: [
      "You keep ownership of the recordings, transcripts, and notes you create. You grant us a limited license to store and process that content only as needed to provide the Service to you.",
    ],
  },
  {
    id: "live-transcription",
    title: "Live transcription",
    body: [
      "Live transcription uses your browser's speech recognition, which Crab.ai does not control. Depending on your browser and settings, your audio may be sent to the browser's provider (for example, Google for Chrome) to be turned into text, under that provider's terms. Crab.ai does not receive or store the audio. The Crab.ai app on an iPhone with iOS 26 or later does this on the phone itself where it supports the language.",
    ],
  },
  {
    id: "ai-output",
    title: "AI-generated output",
    body: [
      "Transcriptions and AI assistant responses are generated automatically and may contain errors. Review important information before relying on it.",
    ],
  },
  {
    id: "termination",
    title: "Termination",
    body: [
      "You may delete your account at any time. We may suspend or terminate accounts that violate these Terms.",
    ],
  },
  {
    id: "disclaimers",
    title: "Disclaimers and liability",
    body: [
      "The Service is provided \"as is\" without warranties of any kind. To the fullest extent permitted by law, Crab.ai is not liable for any indirect, incidental, or consequential damages arising from your use of the Service.",
    ],
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: [
      "We may update these Terms from time to time. If we make material changes, we will notify you through the Service or by email. Continued use after changes take effect means you accept the updated Terms.",
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      summary="The rules for using Crab.ai. Please read them carefully: by using the Service, you agree to them."
      lastUpdated="December 6, 2026"
      sections={SECTIONS}
      related={{ href: "/privacy", label: "Privacy Policy" }}
    />
  );
}
