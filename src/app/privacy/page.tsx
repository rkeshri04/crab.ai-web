import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Privacy Policy · Crab.ai" };

// Placeholder template: replace with reviewed legal text before launch.
const SECTIONS: LegalSection[] = [
  {
    id: "overview",
    title: "Overview",
    body: [
      "This Privacy Policy explains what information Crab.ai collects, how we use it, and the choices you have. It applies to the Crab.ai website and app (the \"Service\").",
    ],
  },
  {
    id: "information-we-collect",
    title: "Information we collect",
    body: [
      [
        "Account information: your email address, your name if you give one at sign-up or set one in settings, and, if you sign in with Google, your name and profile picture.",
        "Content:transcripts, the moments you mark in a recording, notes, folders, and messages you send to the AI assistant.",
        "Planner items: the exams, quizzes, assignments, class preparation and exam hints found in your transcripts, each with the words it was found in, and the items you add yourself with your notes.",
        "Usage information: basic technical data such as browser type, device information, and pages visited.",
        "Usage counts: how many recordings you start, how many AI answers and summaries you ask for and how many lectures are checked for the Planner each day, so that the limits of your plan can be applied. They contain none of your content.",
      ],
    ],
  },
  {
    id: "how-we-use",
    title: "How we use your information",
    body: [
      [
        "To provide the Service, including transcription and AI assistant features.",
        "To keep your account secure and prevent abuse.",
        "To communicate with you about your account and important changes.",
        "To understand how the Service is used and improve it.",
      ],
      "We do not sell your personal information.",
    ],
  },
  {
    id: "live-transcription",
    title: "Live transcription",
    body: [
      "Live transcription uses your browser's speech recognition. Depending on your browser and settings, your audio may be sent to the browser's provider (for example, Google for Chrome) to be turned into text, and that provider's privacy policy applies to it. Crab.ai does not receive or store the audio.",
      "In the Crab.ai app on an iPhone with iOS 26 or later, Apple's speech recognition on the phone itself turns your audio into text, also while the phone is locked. The audio is not saved or sent anywhere. The text is kept on the phone until the app has stored it with your recording. In a language the phone does not have, the app works like a browser, as described above. While you record, the Lock Screen and the Dynamic Island show the recording's title and length.",
    ],
  },
  {
    id: "ai-features",
    title: "AI features",
    body: [
      "When you ask the AI assistant something, our server sends what it needs to answer to our AI processing provider, Cloudflare. Transcripts are first passed through a filter that removes inappropriate words.",
      [
        "A question inside a recording sends that recording's transcript, the moments you marked in it, your question and recent messages of that conversation.",
        "\"Catch me up\", while you are recording, sends the last few minutes of the transcript. We do not store its answer.",
        "A question in Chat covers all your recordings that are not in Trash, or only the folders and recordings you mention with \"@\", so one question can send text from many recordings. Long transcripts may be sent only in part or as a summary.",
        "With a Chat question we also send the titles, folder names, dates and lengths of the recordings it covers, the moments you marked in those whose transcript is sent, your question and recent messages of that chat.",
        "A Chat question also sends today's date on your device and the Planner items it covers: their types, titles, course folder names, dates, times and whether they are done or still suggested. Your notes on them are not sent.",
        "When a Chat question without mentions covers more lectures than fit in one question, the question and the one before it are also sent to be turned into numbers (an embedding). They are compared with the search index of your recordings, so the lectures the question is most about are sent first.",
        "A summary of a recording may be generated from its transcript after you save it.",
        "After you save a recording, or when you ask a question in Chat that covers older ones, its transcript is cut into pieces that are turned into numbers (embeddings), so that Chat can find the lectures a question is about. This sends the transcript's text. We keep the numbers, which are only used to search and are never sent with a question, not copies of the pieces. They are removed with the recording.",
        "After you save a recording, or when you ask for older ones to be checked, its transcript may be checked for exams and deadlines. This sends the transcript, the date of the lecture, and the types, titles, course folder names and dates of items already in your Planner, including ones you dismissed.",
      ],
      "Your questions and the answers are saved to your account. Deleting a chat removes it permanently. Deleting a recording does not change answers already saved in a chat, which may still quote or describe it. AI answers can be wrong, so check anything important against your transcript.",
    ],
  },
  {
    id: "sharing",
    title: "How we share information",
    body: [
      "We share information only with service providers that help us run the Service, such as hosting, authentication, and AI processing providers, and only as needed for them to perform those services. We may also disclose information if required by law.",
    ],
  },
  {
    id: "retention",
    title: "Data retention",
    body: [
      "We keep your content for as long as your account is active. When you delete a recording or your account, we delete the associated data within a reasonable period, except where we are required to keep it by law.",
      "Deleting a Planner item you added removes it. One found in a lecture is kept as dismissed instead, hidden from your Planner, so that it is not suggested again.",
      "Deleting a recording removes the exam hints and unconfirmed Planner items found in it. Items you confirmed or dismissed stay, without the quote from the lecture but with the words the lecturer used for the date, such as \"after the break\".",
      "Usage counts stay when you delete a recording or a chat, and are removed with your account.",
      "Deleting your account in settings removes it from our database right away, with your recordings (also those in Trash), transcripts, summaries, search indexes, folders, chats and Planner items. It cannot be undone. Transcript text that another device has not uploaded yet stays in that browser until you clear the site's data.",
    ],
  },
  {
    id: "security",
    title: "Security",
    body: [
      "We use industry-standard measures to protect your data, including encryption in transit and access controls. No method of transmission or storage is completely secure, but we work to protect your information.",
    ],
  },
  {
    id: "your-rights",
    title: "Your rights",
    body: [
      "Depending on where you live, you may have the right to access, correct, export, or delete your personal information. You can delete recordings and your account from within the app, or contact us for help.",
    ],
  },
  {
    id: "children",
    title: "Children's privacy",
    body: [
      "The Service is not directed to children under 13, and we do not knowingly collect personal information from them.",
    ],
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: [
      "We may update this Privacy Policy from time to time. If we make material changes, we will notify you through the Service or by email.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      summary="Your lectures and notes are yours. Here's what we collect, why, and how you stay in control."
      lastUpdated="December 23, 2026"
      sections={SECTIONS}
      related={{ href: "/terms", label: "Terms of Service" }}
    />
  );
}
