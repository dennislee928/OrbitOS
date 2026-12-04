// No same-origin, navigation, popup, form, or storage privileges.
export default function SandboxedApp({ code, title = 'Installed app' }) {
  return (
    <iframe
      title={title}
      src="/package-runner.html"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="w-full h-full border-0"
      // The browsing-context name transports source as text, never as HTML.
      // The runner consumes it once and clears it before executing the app.
      name={code}
    />
  );
}
