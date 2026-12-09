import type { Metadata } from "next";
import { LegalPage } from "../components/LegalPage";

export const metadata: Metadata = { title: "Privacy · Jewelry Creator Studio" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy" updated="December 8, 2026">
      <p>This page explains what Jewelry Creator Studio collects and why. We collect as little as we can.</p>
      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Your email,</strong> if you sign in, so you can get back to your saved shoots.
        </li>
        <li>
          <strong>Your uploads</strong> (product photos, model photos, references, music) to make your results.
        </li>
        <li>
          <strong>Your results,</strong> saved to your private library when you are signed in.
        </li>
        <li>
          <strong>Feedback</strong> you send us, and basic technical logs (such as errors and IP addresses for usage limits).
        </li>
      </ul>
      <h2>Who processes it</h2>
      <ul>
        <li>Google (Gemini) makes the shot brief, photos and revision ideas from your uploads.</li>
        <li>fal.ai makes videos from the shot you pick.</li>
        <li>Supabase stores accounts and saved shoots; Vercel hosts the app.</li>
      </ul>
      <p>We don&apos;t sell your data or use it for advertising.</p>
      <h2>How long we keep it</h2>
      <ul>
        <li>Uploads are used for your shoot and not kept after it, unless you are signed in and the result is saved.</li>
        <li>Saved shoots stay until you delete them in My shoots, or delete your account.</li>
      </ul>
      <h2>Your choices</h2>
      <p>
        You can delete any saved shoot at any time. To delete your account and all its data, send a request with the
        Feedback button.
      </p>
    </LegalPage>
  );
}
