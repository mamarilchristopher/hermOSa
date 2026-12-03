import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy policy · Hermosa Aesthetics" };

/** update-0118 (CHRIS Dec 4): public privacy policy for the Messenger ad tagging (needed for Meta's app review). */
export default function PrivacyPage() {
  return (
    <div className="center">
      <div className="card auth-card privacy">
        <img className="logo-light" src="/hermosa-logo-transparent.png" alt="Hermosa Aesthetics" />
        <img className="logo-dark" src="/hermosa-logo-dark.png" alt="Hermosa Aesthetics" />
        <h1>Privacy policy</h1>
        <p className="muted small">Hermosa Aesthetics · Hermosa OS · Updated December 4, 2026</p>

        <h2>Who we are</h2>
        <p>Hermosa Aesthetics runs aesthetic clinics in Quezon City, Fairview, Sta. Maria (Bulacan) and Marikina. Hermosa OS is
          the internal system our staff use to run bookings and the clinics.</p>

        <h2>What we collect from Messenger</h2>
        <p>When you send a message to one of our Facebook pages after tapping one of our ads, Facebook tells us:</p>
        <ul>
          <li>which of our pages you messaged,</li>
          <li>your Facebook name and the ID Facebook gives you for that page,</li>
          <li>which of our ads you came from, and when.</li>
        </ul>
        <p>We do not store the content of your messages in Hermosa OS.</p>

        <h2>Why we use it</h2>
        <p>Only to know which of our ads lead to bookings, so we can spend on the ads that help our clients. We match your
          Facebook name to your booking with us. We do not sell or share this information, and we do not use it for anything else.</p>

        <h2>Who can see it</h2>
        <p>Only our owners, our general manager and the staff who handle bookings, inside Hermosa OS. It is stored securely
          with our database provider.</p>

        <h2>How long we keep it</h2>
        <p>Only as long as we need it to measure our ads. You can ask us to delete it at any time.</p>

        <h2>Deleting your information</h2>
        <p>Send a message to any Hermosa Aesthetics Facebook page saying &quot;Please delete my data&quot;. We will delete the
          ad and name information linked to you and confirm in the same chat.</p>
      </div>
    </div>
  );
}
