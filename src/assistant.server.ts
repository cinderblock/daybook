import { Claude } from './assistant/claude.ts';
import type { Assistant } from './assistant/types.ts';
import { config } from './config.server.ts';

/** Null without an API key: everything it helps with is then hidden, and the rest works the same. */
export const assistant: Assistant | null = config.anthropicApiKey ? new Claude(config.anthropicApiKey) : null;
