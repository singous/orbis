package bot

import (
	"context"
	"log/slog"
	"time"
)

// Serve drains only explicit runs, one at a time per worker. The caller owns
// cancellation and joins this loop before closing storage. Without an adapter
// there is no polling and not even a model discovery request.
func (s *Service) Serve(ctx context.Context, log *slog.Logger) {
	if s.generator == nil {
		return
	}
	const idle = time.Second
	timer := time.NewTimer(0)
	defer timer.Stop()
	for ctx.Err() == nil {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		handled, err := s.ProcessNext(ctx)
		if err != nil && ctx.Err() == nil {
			log.ErrorContext(ctx, "Bot run failed", "error", err)
		}
		if handled && err == nil {
			timer.Reset(0)
		} else {
			timer.Reset(idle)
		}
	}
}
