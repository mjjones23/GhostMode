import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import DarkBackground from './components/DarkBackground';
import ReminderBootstrap from './components/ReminderBootstrap';
import RootNavigator from './navigation/RootNavigator';
import { AuthProvider } from './context/AuthContext';
import { StreakProvider } from './context/StreakContext';
import { PremiumProvider } from './context/PremiumContext';
import { MusicPlayerProvider } from './context/MusicPlayerContext';

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <PremiumProvider>
          <ReminderBootstrap />
          <StreakProvider>
            <MusicPlayerProvider>
              <DarkBackground>
                <StatusBar style="light" />
                <RootNavigator />
              </DarkBackground>
            </MusicPlayerProvider>
          </StreakProvider>
        </PremiumProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
