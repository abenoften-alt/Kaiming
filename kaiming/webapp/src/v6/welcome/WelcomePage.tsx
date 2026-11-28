import type { ProjectRow } from '../../state/useWorkspace';
import type { RpcClient } from '../../api/rpc';
import type { CatalogModel } from '../../settings/config-model';
import { ProviderForm } from '../../settings/ProviderForm';

export interface V6WelcomePageProps {
  readonly projects: readonly ProjectRow[];
  readonly rpc: RpcClient;
  readonly catalog: readonly CatalogModel[];
  readonly onAddProject: () => void;
  readonly onOpenSettings: () => void;
  readonly onProviderSaved: (message: string) => void;
  readonly onStart: () => void;
}

export function V6WelcomePage({ projects, rpc, catalog, onAddProject, onOpenSettings, onProviderSaved, onStart }: V6WelcomePageProps) {
  return (
    <section className="v6-welcome" data-testid="v6-welcome">
      <div className="v6-welcome-in">
        <div>
          <h1>两步开始</h1>
          <div className="lead">没有模型也能先看项目、待办和报告，只是消息不会被执行。</div>
        </div>
        <div className="v6-welcome-grid">
          <div className="v6-welcome-card">
            <div className="v6-welcome-step"><b>1 · 添加一个模型服务</b></div>
            <div className="desc">和 设置 › Providers 里的表单相同：选协议、填地址和密钥、从目录选模型，用一次真实请求确认能用。</div>
            <ProviderForm
              inline
              rpc={rpc}
              editing={{ providerId: null, revision: null }}
              provider={undefined}
              catalog={catalog}
              onSaved={onProviderSaved}
              onClose={() => undefined}
            />
            <div className="v6-welcome-actions"><button type="button" className="btn" onClick={onOpenSettings}>打开完整设置</button></div>
          </div>
          <div className="v6-welcome-card">
            <div className="v6-welcome-step"><b>2 · 添加一个项目目录</b></div>
            <div className="desc">空目录或已有代码的仓库都可以。目录在运行 Server 的这台机器上；只记录路径，不复制项目，添加时不改任何文件。</div>
            <div className="v6-welcome-actions">
              <button type="button" className="btn pri" onClick={onAddProject}>添加项目</button>
              {projects.length > 0 && <button type="button" className="btn" onClick={onStart}>进入工作台</button>}
            </div>
          </div>
        </div>
        {projects.length > 0 && (
          <div className="card" style={{ padding: 14 }}>
            <div className="cap" style={{ marginBottom: 8 }}>已有项目</div>
            {projects.slice(0, 5).map((project) => (
              <div key={project.projectId} className="row" style={{ padding: '5px 0' }}>
                <span className="b5">{project.realPath.split('/').filter(Boolean).pop()}</span>
                <span className="sp" />
                <span className="t12 f3">{project.realPath}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
