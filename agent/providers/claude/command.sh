provider_command=(
  claude --print
  --permission-mode default --permission-prompt-tool stdio
  --json-schema "$schema" --output-format stream-json --input-format stream-json
  --verbose --append-system-prompt "$policy"
)
