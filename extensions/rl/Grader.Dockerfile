# Build separately from an empty context. No workspace or oracle in the image.
FROM python:3.12.8-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends iverilog \
    && rm -rf /var/lib/apt/lists/* \
    && echo "module check; initial \$finish; endmodule" > /tmp/check.v \
    && iverilog -o /tmp/check /tmp/check.v && vvp /tmp/check
