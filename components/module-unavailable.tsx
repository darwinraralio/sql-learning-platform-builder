export function ModuleUnavailable({ name }: { name: string }) {
  return (
    <main className="module-unavailable">
      <p>Module unavailable</p>
      <h1>{name} is currently hidden</h1>
      <p>Your instructor has not made this module visible to students yet.</p>
      <a href="/">Return to SQLStudio</a>
    </main>
  )
}
