/** Why the weight is lower after a long break (resolveComeback in prescription.js). */
export default function ComebackNote({ comeback }) {
  return comeback ? (
    <p className="mt-2 rounded-block bg-accent-tint px-3 py-2 text-sm font-medium text-accent-soft">
      {comeback.message}
    </p>
  ) : null;
}
