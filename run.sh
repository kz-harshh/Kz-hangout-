#!/bin/sh
# Start KZ Hangout.  PORT=4030 HOST=0.0.0.0 by default.
set -e
cd "$(dirname "$0")"
exec node server/server.js
