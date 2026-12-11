export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-banner" role="alert">
      <p>{message}</p>
      {onRetry && <button className="text-action" type="button" onClick={onRetry}>Retry</button>}
    </div>
  );
}
