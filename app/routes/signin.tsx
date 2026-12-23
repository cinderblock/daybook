import { Alert, Button, Container, Text, Title } from '@mantine/core';
import { useState } from 'react';

import { authClient } from '../auth-client.ts';

export default function SignIn() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setBusy(true);
    setError(null);
    const result = await authClient.signIn.passkey();
    if (result?.error) {
      setError(result.error.message ?? "That passkey didn't work.");
      setBusy(false);
      return;
    }
    // A full load, so the page comes back signed in.
    window.location.replace('/');
  }

  return (
    <Container size="xs" py="xl">
      <Title order={1}>Daybook</Title>
      <Text my="md">See where the day went, and fill in what's missing.</Text>
      <Button size="lg" loading={busy} onClick={signIn}>
        Sign in with a passkey
      </Button>
      {error && (
        <Alert color="red" mt="md" role="alert">
          {error}
        </Alert>
      )}
    </Container>
  );
}
