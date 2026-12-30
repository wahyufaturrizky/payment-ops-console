import { Link } from "react-router";
import { Button, Empty } from "~/components/ui";

export default function NotFound() {
  return <Empty title="Lost in space" body={<>This page doesn't exist. <Link to="/"><Button variant="ghost" size="sm">Back to dashboard</Button></Link></>} />;
}
