import type { Metadata } from "next";
import { WelcomeContent } from "./welcome-content";

export const metadata: Metadata = {
  title: "FacePay — Pay with Your Face. Seamless & Secure.",
  description:
    "Next-generation contactless facial recognition biometric identification and payment platform powered by deep ArcFace embeddings.",
};

export default function WelcomePage() {
  return <WelcomeContent />;
}
