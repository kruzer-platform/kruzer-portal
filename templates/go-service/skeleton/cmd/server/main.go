// Command server runs the service: the HTTP API on $PORT (default 8080) with a graceful
// shutdown on SIGTERM, as Kubernetes expects.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/${{ values.org }}/${{ values.name }}/internal/httpapi"
{% if values.withMcp %}	"github.com/${{ values.org }}/${{ values.name }}/internal/mcpserver"
{% endif %})

const name = "${{ values.name }}"

// version is set at build time (-ldflags "-X main.version=<commit>").
var version = "dev"

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil)).With("service", name, "version", version)
	if err := run(log); err != nil {
		log.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	api := httpapi.New()
{% if values.withMcp %}	extra := map[string]http.Handler{
		"/mcp": mcpserver.Handler(mcpserver.NewServer(name, version)),
	}
{% else %}	var extra map[string]http.Handler
{% endif %}	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           api.Handler(extra),
		ReadHeaderTimeout: 5 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	errs := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", srv.Addr)
		errs <- srv.ListenAndServe()
	}()
	api.SetReady(true)

	select {
	case err := <-errs:
		return err
	case <-ctx.Done():
	}

	log.Info("shutting down")
	api.SetReady(false)
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
