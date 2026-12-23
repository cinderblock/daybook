import { Alert, Button, Container, Text, Title } from '@mantine/core';
import { useState } from 'react';

import { authClient } from '../auth-client.ts';

/** Reached from `bun run setup-link`. The secret is in the fragment, so it's never in a server log. */
export default function Setup() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    const context = window.location.hash.slice(1);
    if (!context) return setError('This link is missing its code. Open the whole link.');
    setBusy(true);
    setError(null);
    const result = await authClient.passkey.addPasskey({ context, name: 'Setup link', createSession: true });
    if (result?.error) {
      setError(result.error.message ?? "The passkey wasn't saved.");
      setBusy(false);
      return;
    }
    window.location.replace('/');
  }

  return (
    <Container size="xs" py="xl">
      <Title order={1}>Add a passkey</Title>
      <Text my="md">It signs you in to Daybook from now on. This link works once.</Text>
      <Button size="lg" loading={busy} onClick={create}>
        Create passkey
      </Button>
      {error && (
        <Alert color="red" mt="md" role="alert">
          {error}
        </Alert>
      )}
    </Container>
  );
}
