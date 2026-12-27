// Shown only on the test site, so it is obvious which version of the app is open.
export const PreviewBanner = () => {
  if (typeof window === "undefined" || !window.location.hostname.startsWith("gananote-preview")) return null;
  return (
    <div role="status" className="bg-gold px-3 py-1.5 text-center text-sm font-semibold text-foreground">
      אתר בדיקה: זו הגרסה החדשה
    </div>
  );
};
