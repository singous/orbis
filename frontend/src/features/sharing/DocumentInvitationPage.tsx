import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@orbis/ui/button";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { joinDocument, sharedDocuments } from "./collaborators-api";

export function DocumentInvitationPage() {
  const { token = "" } = useParams();
  const auth = useAuthRequest();
  const navigate = useNavigate();
  const [status, setStatus] = useState<"available" | "pending" | "rejected">("available");
  const join = useMutation({
    mutationFn: () => joinDocument(token, auth),
    onSuccess: (result) => {
      if (result.status === "joined") navigate(`/collaborating-documents/${result.document_id}`, { replace: true });
      else setStatus(result.status);
    },
  });
  return (
    <main className="mx-auto grid max-w-lg gap-4 p-8">
      <h1 className="text-xl font-semibold">文档协作邀请</h1>
      <p>
        {status === "rejected"
          ? "这次申请已被拒绝。"
          : status === "pending"
            ? "申请已提交，等待作者审批。审批通过后，可以从“与我协作”打开文档。"
            : "使用当前账号加入这份文档。开启审批的链接会先向作者提交申请。"}
      </p>
      {join.isError ? <p role="alert">{join.error.message}</p> : null}
      <Button disabled={join.isPending || status === "rejected"} onClick={() => join.mutate()}>
        {join.isPending ? "正在处理…" : status === "pending" ? "检查审批结果" : "接受邀请"}
      </Button>
      <Link to="/collaborating-documents">与我协作</Link>
    </main>
  );
}

export function CollaboratingDocumentsPage() {
  const auth = useAuthRequest();
  const query = useQuery({
    queryKey: ["collaborating-documents"],
    queryFn: () => sharedDocuments(auth),
    refetchInterval: 15_000,
  });
  return (
    <main className="mx-auto grid max-w-3xl gap-4 p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">与我协作</h1>
        <Link to="/">返回工作区</Link>
      </div>
      {query.isPending ? <p>正在读取文档…</p> : null}
      {query.isError ? (
        <Button variant="secondary" onClick={() => void query.refetch()}>
          重试读取
        </Button>
      ) : null}
      {query.data?.map((item) => (
        <Link
          className="rounded-lg border p-4"
          key={item.document_id}
          to={`/collaborating-documents/${item.document_id}`}
        >
          {item.title}
          <span className="ml-3 text-sm text-muted-foreground">{item.role === "editor" ? "可编辑" : "可查看"}</span>
        </Link>
      ))}
      {query.data?.length === 0 ? <p>接受邀请后，文档会显示在这里。</p> : null}
    </main>
  );
}
