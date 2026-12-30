-- عزل البيانات على مستوى الصفوف داخل PostgreSQL.
-- التطبيق يتصل بحساب محدود (ليس مالك الجداول)، فتسري عليه كل السياسات التالية
-- حتى لو وُجد خطأ برمجي في استعلام ما.

CREATE FUNCTION app_units(setting text) RETURNS uuid[] LANGUAGE sql STABLE AS
$$ SELECT string_to_array(NULLIF(current_setting(setting, true), ''), ',')::uuid[] $$;
CREATE FUNCTION app_user() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

ALTER TABLE core_document ENABLE ROW LEVEL SECURITY;
CREATE POLICY doc_select ON core_document FOR SELECT USING (unit_id = ANY ((SELECT app_units('app.view_units'))::uuid[]));
CREATE POLICY doc_insert ON core_document FOR INSERT WITH CHECK (unit_id = ANY ((SELECT app_units('app.write_units'))::uuid[]));
CREATE POLICY doc_update ON core_document FOR UPDATE
  USING (unit_id = ANY ((SELECT app_units('app.write_units'))::uuid[]))
  WITH CHECK (unit_id = ANY ((SELECT app_units('app.write_units'))::uuid[]));

ALTER TABLE core_documentversion ENABLE ROW LEVEL SECURITY;
CREATE POLICY ver_select ON core_documentversion FOR SELECT
  USING (EXISTS (SELECT 1 FROM core_document d WHERE d.id = document_id));
CREATE POLICY ver_insert ON core_documentversion FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM core_document d WHERE d.id = document_id
                      AND d.unit_id = ANY ((SELECT app_units('app.write_units'))::uuid[])));

ALTER TABLE core_attachment ENABLE ROW LEVEL SECURITY;
CREATE POLICY att_select ON core_attachment FOR SELECT USING (
  (document_id IS NULL AND uploaded_by_id = (SELECT app_user()))
  OR EXISTS (SELECT 1 FROM core_document d WHERE d.id = document_id));
CREATE POLICY att_insert ON core_attachment FOR INSERT WITH CHECK (
  (document_id IS NULL AND uploaded_by_id = (SELECT app_user()))
  OR EXISTS (SELECT 1 FROM core_document d WHERE d.id = document_id
             AND d.unit_id = ANY ((SELECT app_units('app.write_units'))::uuid[])));
CREATE POLICY att_update ON core_attachment FOR UPDATE
  USING ((document_id IS NULL AND uploaded_by_id = (SELECT app_user()))
         OR EXISTS (SELECT 1 FROM core_document d WHERE d.id = document_id
                    AND d.unit_id = ANY ((SELECT app_units('app.write_units'))::uuid[])))
  WITH CHECK (EXISTS (SELECT 1 FROM core_document d WHERE d.id = document_id
                      AND d.unit_id = ANY ((SELECT app_units('app.write_units'))::uuid[])));
CREATE POLICY att_delete ON core_attachment FOR DELETE
  USING (document_id IS NULL AND uploaded_by_id = (SELECT app_user()));

CREATE FUNCTION app_sub_visible(district uuid, status text) RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT CASE current_setting('app.sub_scope', true)
     WHEN 'section' THEN status <> 'draft'
     ELSE district::text = current_setting('app.sub_scope', true) END $$;
CREATE FUNCTION app_sub_write() RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT current_setting('app.sub_write', true) = 'on' $$;

ALTER TABLE core_submission ENABLE ROW LEVEL SECURITY;
CREATE POLICY sub_select ON core_submission FOR SELECT USING (app_sub_visible(district_id, status));
CREATE POLICY sub_insert ON core_submission FOR INSERT
  WITH CHECK (app_sub_write() AND app_sub_visible(district_id, status));
CREATE POLICY sub_update ON core_submission FOR UPDATE
  USING (app_sub_write() AND app_sub_visible(district_id, status))
  WITH CHECK (app_sub_write() AND app_sub_visible(district_id, status));

ALTER TABLE core_submissionfile ENABLE ROW LEVEL SECURITY;
CREATE POLICY subf_select ON core_submissionfile FOR SELECT
  USING (EXISTS (SELECT 1 FROM core_submission s WHERE s.id = submission_id));
CREATE POLICY subf_insert ON core_submissionfile FOR INSERT
  WITH CHECK (app_sub_write() AND EXISTS (SELECT 1 FROM core_submission s WHERE s.id = submission_id));

ALTER TABLE core_submissionevent ENABLE ROW LEVEL SECURITY;
CREATE POLICY sube_select ON core_submissionevent FOR SELECT
  USING (EXISTS (SELECT 1 FROM core_submission s WHERE s.id = submission_id));
CREATE POLICY sube_insert ON core_submissionevent FOR INSERT
  WITH CHECK (app_sub_write() AND EXISTS (SELECT 1 FROM core_submission s WHERE s.id = submission_id));

ALTER TABLE core_notification ENABLE ROW LEVEL SECURITY;
CREATE POLICY note_select ON core_notification FOR SELECT USING (user_id = (SELECT app_user()));
CREATE POLICY note_update ON core_notification FOR UPDATE
  USING (user_id = (SELECT app_user())) WITH CHECK (user_id = (SELECT app_user()));
CREATE POLICY note_insert ON core_notification FOR INSERT WITH CHECK (true);

ALTER TABLE core_auditlog ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_select ON core_auditlog FOR SELECT
  USING (scope = ANY (string_to_array(current_setting('app.audit_scopes', true), ',')));
CREATE POLICY audit_insert ON core_auditlog FOR INSERT WITH CHECK (true);

-- لا أحد، حتى مالك الجداول، يعدّل سجل التدقيق أو إصدارات الوثائق أو أحداث المعاملات
CREATE FUNCTION app_append_only() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION 'السجل % إلحاقي فقط ولا يقبل التعديل أو الحذف', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON core_auditlog
  FOR EACH STATEMENT EXECUTE FUNCTION app_append_only();
CREATE TRIGGER version_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON core_documentversion
  FOR EACH STATEMENT EXECUTE FUNCTION app_append_only();
CREATE TRIGGER event_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON core_submissionevent
  FOR EACH STATEMENT EXECUTE FUNCTION app_append_only();

-- منع منح مستخدم ناحية أي وصول خارج ناحيته، ومنع منح أي مستخدم وصولاً إلى ناحية
CREATE FUNCTION app_check_grant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT kind FROM core_unit WHERE id = NEW.unit_id) = 'district'
     OR (SELECT u.kind FROM core_user x JOIN core_unit u ON u.id = x.unit_id WHERE x.id = NEW.user_id) = 'district' THEN
    RAISE EXCEPTION 'لا يجوز منح صلاحيات بين النواحي والقسم';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER grant_isolation BEFORE INSERT OR UPDATE ON core_unitgrant
  FOR EACH ROW EXECUTE FUNCTION app_check_grant();

-- المعرف والرمز والنوع ثوابت لا تتغير عند إعادة التسمية
CREATE FUNCTION app_unit_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.code <> OLD.code OR NEW.kind <> OLD.kind THEN
    RAISE EXCEPTION 'معرف الجهة ورمزها ثابتان';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER unit_fixed BEFORE UPDATE ON core_unit FOR EACH ROW EXECUTE FUNCTION app_unit_fixed();
