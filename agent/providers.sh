#!/usr/bin/env bash
# Run the selected provider with its native environment and approval protocol.

load_provider_command() {
  local provider="$1"
  local command_file="$ROOT/agent/providers/$provider/command.sh"
  [[ -f $command_file && ! -L $command_file ]] || return 2
  provider_command=()
  source "$command_file"
  ((${#provider_command[@]} > 0))
}

provider_command_mode() {
  local provider="$1"
  local mode=safe token value seen_agent=false
  local i
  case "$provider" in
    claude)
      for ((i = 0; i < ${#provider_command[@]}; i++)); do
        token="${provider_command[i]}"
        if [[ $token == --dangerously-skip-permissions ]]; then
          mode=unrestricted
        elif [[ $token == --permission-mode=* ]]; then
          value="${token#*=}"
          [[ $value == bypassPermissions ]] && mode=unrestricted || mode=safe
        elif [[ $token == --permission-mode && $((i + 1)) -lt ${#provider_command[@]} ]]; then
          value="${provider_command[++i]}"
          [[ $value == bypassPermissions ]] && mode=unrestricted || mode=safe
        fi
      done
      ;;
    codex)
      for token in "${provider_command[@]}"; do
        [[ $token == app-server ]] && break
        [[ $token == --dangerously-bypass-approvals-and-sandbox ]] && mode=unrestricted
      done
      ;;
    grok)
      for ((i = 0; i < ${#provider_command[@]}; i++)); do
        token="${provider_command[i]}"
        [[ $token == stdio ]] && break
        if [[ $token == --permission-mode=bypassPermissions && $seen_agent == false ]]; then
          mode=unrestricted
        elif [[ $token == --permission-mode && $seen_agent == false
             && $((i + 1)) -lt ${#provider_command[@]}
             && ${provider_command[i + 1]} == bypassPermissions ]]; then
          mode=unrestricted
          ((i += 1))
        elif [[ $token == agent ]]; then
          seen_agent=true
        elif [[ $seen_agent == true && ($token == --always-approve || $token == --yolo) ]]; then
          mode=unrestricted
        fi
      done
      ;;
  esac
  printf '%s\n' "$mode"
}

cancel_adapter() {
  local pid="$1"
  kill -TERM "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  exit 143
}

run_adapter() {
  local provider="$1"
  local mode
  mode=$(provider_command_mode "$provider")
  Q_AGENT_POLICY="$policy" Q_PROVIDER_MODE="$mode" Q_PROVIDER_CWD="$work" \
    python3 "$ROOT/bin/omarchy-q-provider" "$provider" "$prompt_file" \
    "$agent_out" "$agent_err" "$schema_file" -- \
    "${provider_command[@]}" <&0 &
  local adapter_pid
  adapter_pid=$!
  trap 'cancel_adapter "$adapter_pid"' TERM INT HUP
  local rc=0
  wait "$adapter_pid" || rc=$?
  trap - TERM INT HUP
  return "$rc"
}

run_provider() {
  local -a provider_command=()
  load_provider_command "$agent" || return 2
  run_adapter "$agent"
}
