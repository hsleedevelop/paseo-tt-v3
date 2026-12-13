import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { CardScreen } from "./client/card-screen";
import { TtPill } from "./client/composer-pill";
import { DashboardScreen } from "./client/dashboard-screen";
import { ProjectScreen } from "./client/project-screen";
import { ProjectsScreen } from "./client/projects-screen";

const SCREENS = new Set(["dashboard", "card", "projects", "project"]);

function DashboardItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="ListTodo"
      active={SCREENS.has(currentScreen?.screenId ?? "")}
      onPress={() => openScreen({ screenId: "dashboard" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addScreen({ id: "dashboard", title: "TT v3", Component: DashboardScreen }),
    client.addScreen({ id: "card", title: "TT v3 카드", Component: CardScreen }),
    client.addScreen({ id: "projects", title: "TT v3 프로젝트", Component: ProjectsScreen }),
    client.addScreen({ id: "project", title: "TT v3 프로젝트 보드", Component: ProjectScreen }),
    client.addSidebarHeaderItem({ id: "dashboard", title: "TT v3", Component: DashboardItem }),
    client.addComposerPillItem({ id: "tt-v3", title: "TT v3", Component: TtPill }),
  ];
  return () => removers.reverse().forEach((remove) => remove());
}
