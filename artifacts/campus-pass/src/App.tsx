import { Route, Router, Switch, useLocation } from "wouter";
import type { ReactNode } from "react";
import { useCampus, useConnection } from "./v3/adapter";
import { ErrorBoundary } from "@/components/error-boundary";
import { setBaseUrl } from "@workspace/api-client-react";
import { Shell, WorkspaceSkeleton } from "./v3/components";
import Landing from "./v3/landing";
import { BalancePage, Planner, StudentHome, TripsPage } from "./v3/student";
import DriverPage from "./v3/driver";
import OperationsPage from "./v3/operations";
import "./v3/styles.css";
import "./v3/jeeny-theme.css";
import "./v3/ride-experience.css";
import "./v3/campus-studio.css";
import { AccountGate, AccountPage, LIVE, useAccount } from "./v3/account";
import { NotificationPage } from "./v3/notification-center";
setBaseUrl(import.meta.env.VITE_API_BASE_URL || null);
function WorkspaceData({ children }: { children: ReactNode }) {
  const [path] = useLocation();
  const { user } = useAccount();
  const connection = useConnection();
  const state = useCampus();
  if (
    LIVE &&
    path !== "/" &&
    !path.startsWith("/account") &&
    (!connection.loaded || state.currentUser?.id !== user?.id)
  )
    return <WorkspaceSkeleton />;
  return <>{children}</>;
}
export default function App() {
  return (
    <ErrorBoundary>
      <Router base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
        <Shell>
          <AccountGate>
            <WorkspaceData>
              <Switch>
                <Route path="/" component={Landing} />
                <Route path="/account/:mode" component={AccountPage} />
                <Route
                  path="/student/notifications"
                  component={NotificationPage}
                />
                <Route
                  path="/driver/notifications"
                  component={NotificationPage}
                />
                <Route
                  path="/operations/notifications"
                  component={NotificationPage}
                />
                <Route path="/student" component={StudentHome} />
                <Route path="/student/plan" component={Planner} />
                <Route path="/plan" component={Planner} />
                <Route path="/student/trips" component={TripsPage} />
                <Route path="/trips" component={TripsPage} />
                <Route path="/student/balance" component={BalancePage} />
                <Route path="/driver" component={DriverPage} />
                <Route path="/operations" component={OperationsPage} />
                <Route>
                  <div className="empty-state">
                    <h1>Page not found</h1>
                    <a href={`${import.meta.env.BASE_URL}student`}>
                      Return to your week
                    </a>
                  </div>
                </Route>
              </Switch>
            </WorkspaceData>
          </AccountGate>
        </Shell>
      </Router>
    </ErrorBoundary>
  );
}
