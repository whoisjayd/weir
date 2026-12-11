import { Button } from "../../ui/Button";
import { StateMessage } from "../../ui/StateMessage";

export function Unreachable({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <main className="auth-page">
      <StateMessage
        role="alert"
        title="Weir could not load"
        actions={
          <Button variant="primary" onClick={onRetry}>
            Try again
          </Button>
        }
      >
        {message} If the Worker was just deployed, wait a few seconds and try again.
      </StateMessage>
    </main>
  );
}
