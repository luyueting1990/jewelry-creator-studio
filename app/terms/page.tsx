import type { Metadata } from "next";
import { LegalPage } from "../components/LegalPage";

export const metadata: Metadata = { title: "Terms · Jewelry Creator Studio" };

export default function Terms() {
  return (
    <LegalPage title="Terms of use" updated="December 8, 2026">
      <p>
        Jewelry Creator Studio is an early-stage tool that uses AI to make product photos and short videos from images you
        upload. By using it you agree to these terms.
      </p>
      <h2>Your uploads</h2>
      <ul>
        <li>Upload only products, photos, music and references that you own or have permission to use.</li>
        <li>
          Upload photos of a real person only if it is you, or you have that person&apos;s permission. You must confirm this
          before using model photos.
        </li>
        <li>You keep the rights to what you upload. You give us permission to process it only to make your results.</li>
      </ul>
      <h2>Your results</h2>
      <ul>
        <li>You may use the photos and videos you make, including for selling your products.</li>
        <li>
          Results are AI-generated and can contain mistakes, including changes to your product&apos;s shape, color or size.
          Check every result before you publish it, and don&apos;t present an AI image as an unedited photograph where that
          would mislead buyers.
        </li>
        <li>People in AI-model shots are fictional. Don&apos;t present them as real customers or reviewers.</li>
      </ul>
      <h2>Not allowed</h2>
      <ul>
        <li>Sexual content, content involving minors, harassment, or anything illegal.</li>
        <li>Imitating another brand, or making images of a real person without consent.</li>
        <li>Trying to get around usage limits or overload the service.</li>
      </ul>
      <h2>The service</h2>
      <ul>
        <li>The service is provided as is, may change, and may sometimes be unavailable.</li>
        <li>Daily usage limits apply. Paid plans, when offered, will list their terms at checkout.</li>
        <li>We may remove content or close accounts that break these terms.</li>
      </ul>
      <h2>Contact</h2>
      <p>Questions or takedown requests: use the Feedback button in the app.</p>
    </LegalPage>
  );
}
