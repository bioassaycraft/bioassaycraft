import Home from "./pages/Home.vue";
import ModuleIndexPage from "./pages/ModuleIndexPage.vue";
import AnovaExplorer from "./pages/AnovaExplorer.vue";
import CiExplorer from "./pages/CiExplorer.vue";
import ResidualExplorer from "./pages/ResidualExplorer.vue";
import ConcentrationConverter from "./pages/ConcentrationConverter.vue";
import CfdCalculator from "./pages/CfdCalculator.vue";
import SpecificationLimitCalculator from "./pages/SpecificationLimitCalculator.vue";
import NotFound from "./pages/NotFound.vue";

const targetAssayPage = () => import("./pages/TargetToAssayExplorer.vue");

export const routes = [
  { path: "/", component: Home },
  { path: "/learn/", component: ModuleIndexPage, props: { type: "explore" } },
  { path: "/tools/", component: ModuleIndexPage, props: { type: "tools" } },
  { path: "/learn/anova-explorer/", component: AnovaExplorer },
  {
    path: "/learn/plate-layout-explorer/",
    component: () => import("./pages/PlateLayoutExplorer.vue"),
  },
  { path: "/learn/ci-explorer/", component: CiExplorer },
  { path: "/learn/residual-explorer/", component: ResidualExplorer },
  {
    path: "/learn/target-to-assay-explorer/",
    component: targetAssayPage,
  },
  { path: "/learn/assay-design/", component: targetAssayPage },
  { path: "/tools/converter/", component: ConcentrationConverter },
  { path: "/tools/cfd-calculator/", component: CfdCalculator },
  { path: "/tools/specification-limit-calculator/", component: SpecificationLimitCalculator },
  { path: "/404", component: NotFound },
  { path: "/:pathMatch(.*)*", redirect: "/404" },
];
