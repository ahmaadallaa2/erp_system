import { Attachments, type AttachTo } from "./Attachments";
import { History } from "./History";

/** What stands under a document: its files, then who changed it. */
export function DocumentFoot(props: { on: AttachTo; id: string; canAdd: boolean }) {
  return (
    <>
      <Attachments {...props} />
      <History on={props.on} id={props.id} />
    </>
  );
}
