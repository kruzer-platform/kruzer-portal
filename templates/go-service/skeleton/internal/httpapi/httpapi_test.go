package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func get(t *testing.T, h http.Handler, path string) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec
}

func TestHello(t *testing.T) {
	h := New().Handler(nil)
	for _, tc := range []struct{ path, want string }{
		{"/hello", "hello, world"},
		{"/hello?name=kruzer", "hello, kruzer"},
	} {
		rec := get(t, h, tc.path)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: status %d", tc.path, rec.Code)
		}
		var body map[string]string
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("%s: %v", tc.path, err)
		}
		if body["message"] != tc.want {
			t.Fatalf("%s: message %q, want %q", tc.path, body["message"], tc.want)
		}
	}
}

func TestProbes(t *testing.T) {
	s := New()
	h := s.Handler(nil)
	if rec := get(t, h, "/healthz"); rec.Code != http.StatusOK {
		t.Fatalf("healthz: status %d", rec.Code)
	}
	if rec := get(t, h, "/readyz"); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("readyz before ready: status %d", rec.Code)
	}
	s.SetReady(true)
	if rec := get(t, h, "/readyz"); rec.Code != http.StatusOK {
		t.Fatalf("readyz when ready: status %d", rec.Code)
	}
}

func TestMetrics(t *testing.T) {
	h := New().Handler(nil)
	get(t, h, "/hello")
	rec := get(t, h, "/metrics")
	body, _ := io.ReadAll(rec.Body)
	if !strings.Contains(string(body), `http_requests_total{code="200",route="/hello"} 1`) {
		t.Fatalf("metrics do not count the /hello request:\n%s", body)
	}
}
