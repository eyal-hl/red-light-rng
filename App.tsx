import { backupService, routeWorkspace, widgetHost } from './src/app-context';
import { AppRoot } from './src/ui/AppRoot';

export default function App() {
  return <AppRoot workspace={routeWorkspace} backupService={backupService} widget={widgetHost} />;
}
