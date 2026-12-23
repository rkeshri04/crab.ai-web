// Whether the browser says the microphone is allowed, without asking the user
// for it. Not every browser can say.

/** Tell `onChange` whether access is granted, now and whenever that changes. Returns how to stop. */
export function watchMicPermission(onChange: (granted: boolean) => void): () => void {
  let status: PermissionStatus | undefined;
  let stopped = false;
  const report = () => onChange(status!.state === "granted");

  navigator.permissions?.query({ name: "microphone" as PermissionName }).then(
    (result) => {
      if (stopped) return;
      status = result;
      status.addEventListener("change", report);
      report();
    },
    () => {}, // this browser doesn't know the microphone permission
  );

  return () => {
    stopped = true;
    status?.removeEventListener("change", report);
  };
}
