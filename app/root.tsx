import {
  ColorSchemeScript,
  Container,
  MantineProvider,
  Text,
  Title,
  createTheme,
  mantineHtmlProps,
} from '@mantine/core';
import { useEffect } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, isRouteErrorResponse, useLocation } from 'react-router';

import '@mantine/core/styles.css';
import './app.css';

import type { Route } from './+types/root';

const theme = createTheme({ defaultRadius: 'md', cursorType: 'pointer' });

export const meta: Route.MetaFunction = () => [{ title: 'Daybook' }];

/** Someone with a share link gets a plain page: the installed app would only ask them to sign in. */
const useIsGuest = () => useLocation().pathname === '/shared';

export function Layout({ children }: { children: React.ReactNode }) {
  const guest = useIsGuest();
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#242424" media="(prefers-color-scheme: dark)" />
        <meta name="robots" content="noindex" />
        {/* iOS reads these, not the manifest's display mode. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Daybook" />
        {!guest && <link rel="manifest" href="/manifest.webmanifest" />}
        <link rel="icon" type="image/png" href="/icons/icon-192.png" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
        <ColorSchemeScript defaultColorScheme="auto" />
        <Meta />
        <Links />
      </head>
      <body>
        <MantineProvider theme={theme} defaultColorScheme="auto">
          {children}
        </MantineProvider>
        {/* The feed of days finds its own place. A key that's never repeated is never restored. */}
        <ScrollRestoration getKey={l => (l.pathname.startsWith('/day/') ? crypto.randomUUID() : l.key)} />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  const guest = useIsGuest();
  useEffect(() => {
    if (import.meta.env.PROD && !guest) void navigator.serviceWorker?.register('/sw.js');
  }, [guest]);
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const missing = isRouteErrorResponse(error) && error.status === 404;
  return (
    <Container size="xs" py="xl">
      <Title order={1}>{missing ? 'Nothing here' : 'Something broke'}</Title>
      <Text mt="sm">
        {missing ? 'There is no day at this address.' : 'Reload to try again. The server log has the details.'}{' '}
        <a href="/">Latest day</a>
      </Text>
    </Container>
  );
}
