.PHONY: check

check:
	pnpm run lint
	pnpm run format:check
	pnpm run build
