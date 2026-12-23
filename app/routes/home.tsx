import { Container, Text, Title } from '@mantine/core';
import { redirect } from 'react-router';

import { requireOwner } from '../../src/auth.server.ts';
import { latestDay } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import type { Route } from './+types/home';

export async function loader({ request }: Route.LoaderArgs) {
  await requireOwner(request);
  const latest = latestDay(db);
  if (latest) throw redirect(`/day/${latest}`);
  return null;
}

export default function Home() {
  return (
    <Container size="xs" py="xl">
      <Title order={1}>No days yet</Title>
      <Text mt="sm">A day appears here once your computer sends one.</Text>
    </Container>
  );
}
