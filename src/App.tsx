import { Theme } from '@astryxdesign/core/theme';
import { HashRouter, Route, Routes, useParams } from 'react-router';
import { MessagePage } from './MessagePage.tsx';
import { SpeakerPage } from './speaker/SpeakerPage.tsx';
import { theme } from './theme.ts';

// The token sits after the "#", so browsers never send it to the web host.
export function App() {
  return (
    <Theme theme={theme} mode="light">
      <HashRouter>
        <Routes>
          <Route path="/i/:token" element={<PersonalLink />} />
          <Route
            path="*"
            element={
              <MessagePage title="Open your personal link">
                Dates are reserved through the link in your invitation. If you cannot find it, ask
                the person who invited you to send it again.
              </MessagePage>
            }
          />
        </Routes>
      </HashRouter>
    </Theme>
  );
}

/** The key gives every link its own state, even when one replaces another in the same tab. */
function PersonalLink() {
  const { token = '' } = useParams();
  return <SpeakerPage key={token} token={token} />;
}
