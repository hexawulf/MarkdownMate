import { Switch, Route } from "wouter";
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "@/components/ThemeProvider";
import Editor from "@/pages/Editor";
import NotFound from "@/pages/not-found";

function App() {
  return (
    <ThemeProvider>
      <Toaster />
      <Switch>
        <Route path="/" component={Editor} />
        <Route path="/editor" component={Editor} />
        <Route component={NotFound} />
      </Switch>
    </ThemeProvider>
  );
}

export default App;
