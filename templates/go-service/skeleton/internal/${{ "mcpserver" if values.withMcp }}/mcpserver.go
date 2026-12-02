// Package mcpserver is the service's embedded MCP endpoint (Streamable HTTP at /mcp):
// tools that let agents use this service. Add the service's own tools here.
package mcpserver

import (
	"context"
	"net/http"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// HelloInput is the input of the example tool.
type HelloInput struct {
	Name string `json:"name,omitempty" jsonschema:"who to greet; default: world"`
}

// HelloOutput is the output of the example tool.
type HelloOutput struct {
	Message string `json:"message"`
}

// NewServer returns the MCP server with the service's tools.
func NewServer(name, version string) *mcp.Server {
	s := mcp.NewServer(&mcp.Implementation{Name: name, Version: version}, nil)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "hello",
		Description: "Example tool: greets someone. Replace it with this service's own tools.",
	}, func(_ context.Context, _ *mcp.CallToolRequest, in HelloInput) (*mcp.CallToolResult, HelloOutput, error) {
		name := in.Name
		if name == "" {
			name = "world"
		}
		return nil, HelloOutput{Message: "hello, " + name}, nil
	})
	return s
}

// Handler serves the MCP server over Streamable HTTP.
func Handler(s *mcp.Server) http.Handler {
	return mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return s }, nil)
}
