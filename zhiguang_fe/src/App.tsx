import { Navigate, Route, Routes, useSearchParams } from "react-router-dom";
import HomePage from "./pages/HomePage";
import CreatePage from "./pages/CreatePage";
import LearningPage from "./pages/LearningPage";
import SitesPage from "./pages/SitesPage";
import ProfilePage from "./pages/ProfilePage";
import EditProfilePage from "./pages/EditProfilePage";
import CourseDetailPage from "./pages/CourseDetailPage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import GitHubCallbackPage from "./pages/GitHubCallbackPage";
import CampusCallbackPage from "./pages/CampusCallbackPage";
import OAuthCallbackPage from "./pages/OAuthCallbackPage";
import RequireAuth from "./components/RequireAuth";
import ApplyPage from "./pages/ApplyPage";
import FeedbackPage from "./pages/FeedbackPage";
import MyApplicationsPage from "./pages/MyApplicationsPage";
import MyOrdersPage from "./pages/MyOrdersPage";
import MyMessagesPage from "./pages/MyMessagesPage";
import AdminProductsPage from "./pages/AdminProductsPage";
import MyAgentPage from "./pages/MyAgentPage";
import AdminAgentWorkspacePage from "./pages/AdminAgentWorkspacePage";
import AgentProjectsPage from "./pages/AgentProjectsPage";
import NativeDshEntryPage from "./pages/NativeDshEntryPage";
import AdminAgentProjectsPage from "./pages/AdminAgentProjectsPage";
import RequireAdmin from "./components/RequireAdmin";
import GlobalRagChat from "./features/rag/components/GlobalRagChat";

import VipPage from "./pages/VipPage";
import DeveloperDocsPage from "./pages/DeveloperDocsPage";
import ApiDocsPage from "./pages/ApiDocsPage";
import McpServicesPage from "./pages/McpServicesPage";
import CliToolsPage from "./pages/CliToolsPage";

/** 搜索并入知识广场：保留旧链接里的关键词，统一跳到 /?q=... */
const SearchRedirect = () => {
  const [params] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  return <Navigate to={q ? `/?q=${encodeURIComponent(q)}` : "/"} replace />;
};

function App() {
  return (
    <>
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/search" element={<SearchRedirect />} />
      <Route path="/create" element={<RequireAuth><CreatePage /></RequireAuth>} />
      <Route path="/learn" element={<LearningPage />} />
      <Route path="/sites" element={<SitesPage />} />
      <Route path="/mcp" element={<McpServicesPage />} />
      <Route path="/cli" element={<CliToolsPage />} />
      <Route path="/developers" element={<DeveloperDocsPage />} />
      <Route path="/developers/api" element={<ApiDocsPage />} />
      <Route path="/profile" element={<RequireAuth><ProfilePage /></RequireAuth>} />
      <Route path="/profile/edit" element={<RequireAuth><EditProfilePage /></RequireAuth>} />
      <Route path="/post/:id" element={<RequireAuth><CourseDetailPage /></RequireAuth>} />
      <Route path="/feedback" element={<RequireAuth><FeedbackPage /></RequireAuth>} />
      <Route path="/apply" element={<RequireAuth><ApplyPage /></RequireAuth>} />
      <Route path="/applications" element={<RequireAuth><MyApplicationsPage /></RequireAuth>} />
      <Route path="/orders" element={<RequireAuth><MyOrdersPage /></RequireAuth>} />
      <Route path="/messages" element={<RequireAuth><MyMessagesPage /></RequireAuth>} />
      <Route path="/my-agent" element={<RequireAuth>{import.meta.env.VITE_NATIVE_DSH_ENTRY_ENABLED === "true" ? <NativeDshEntryPage /> : <AgentProjectsPage />}</RequireAuth>} />
      <Route path="/my-agent/conversations" element={<RequireAuth><MyAgentPage /></RequireAuth>} />
      <Route path="/admin/products" element={<RequireAdmin><AdminProductsPage /></RequireAdmin>} />
      <Route path="/admin/agent-workspace" element={<RequireAdmin><AdminAgentProjectsPage /></RequireAdmin>} />
      <Route path="/admin/agent-workspace/conversations" element={<RequireAdmin><AdminAgentWorkspacePage /></RequireAdmin>} />
      <Route path="/vip" element={<VipPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/callback" element={<GitHubCallbackPage />} />
      <Route path="/callback/campus" element={<CampusCallbackPage />} />
      <Route path="/oauth/callback/:provider" element={<OAuthCallbackPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    <GlobalRagChat />
    </>
  );
}

export default App;
