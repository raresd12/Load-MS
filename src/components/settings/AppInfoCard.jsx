import { useState } from "react";
import { Mail } from "lucide-react";
import {
  APP_BUILD,
  APP_VERSION,
  buildProblemReport,
  CONTACT_EMAIL,
  PROBLEM_REPORT_PRIVACY_LINE,
} from "../../lib/appInfo.js";
import { getStorageUsage } from "../../lib/storageHealth.js";

function createReport() {
  return buildProblemReport({
    userAgent: navigator.userAgent,
    screen: window.screen,
    isStandalone: window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
    storageUsage: getStorageUsage().characters,
  });
}

/** Which version this is and how to tell us about a problem (findings #29, #79). */
export default function AppInfoCard() {
  const [message, setMessage] = useState("");

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(createReport().body);
      setMessage("Copied. Paste it into your message and tell us what happened.");
    } catch {
      setMessage(`Could not copy. Please mention version ${APP_VERSION} (${APP_BUILD}) in your message.`);
    }
  }

  return (
    <section className="card p-3 min-[430px]:p-4">
      <p className="text-sm font-semibold text-text-1">Something not working?</p>
      <p className="mt-1 text-sm font-medium leading-6 text-text-2">
        Tell us what happened. {PROBLEM_REPORT_PRIVACY_LINE}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {CONTACT_EMAIL && (
          <button
            type="button"
            onClick={() => {
              window.location.href = createReport().mailto;
            }}
            className="focus-ring btn btn-secondary min-h-11"
          >
            <Mail aria-hidden="true" size={16} />
            Report a problem
          </button>
        )}
        <button type="button" onClick={copyReport} className="focus-ring btn btn-secondary min-h-11">
          Copy app details
        </button>
      </div>
      {CONTACT_EMAIL && (
        <p className="mt-2 break-all text-xs font-medium text-text-2">
          Or write to <span className="select-all font-semibold text-text-1">{CONTACT_EMAIL}</span>
        </p>
      )}
      {message && (
        <p role="status" className="mt-2 text-sm font-medium text-accent-soft">
          {message}
        </p>
      )}
      <p className="mt-3 text-xs font-medium tabular-nums text-text-3">
        Version {APP_VERSION} ({APP_BUILD})
      </p>
    </section>
  );
}
