import { APP_NAME } from '@shared/app-info';

export function App() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 bg-background text-on-background">
      <h1 className="text-3xl font-semibold tracking-tight">{APP_NAME}</h1>
      <p className="text-on-surface-muted">Your documents stay on this computer.</p>
    </main>
  );
}
