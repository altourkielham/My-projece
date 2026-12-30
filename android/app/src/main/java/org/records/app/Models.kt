package org.records.app

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable data class Info(val system_name: String, val logo_text: String, val app: String = "")
@Serializable data class Choice(val key: String, val label: String)
@Serializable data class Constants(
    val doc_types: List<Choice>, val doc_statuses: List<Choice>, val sub_statuses: List<Choice>,
    val roles: List<Choice>, val perms: List<Choice>, val max_upload_mb: Int,
)
@Serializable data class UnitRef(
    val id: String, val code: String, val kind: String, val name: String, val perms: List<String> = emptyList(),
    val count: Int? = null, val viewable: Boolean = true, val renamable: Boolean = false,
)
@Serializable data class Me(
    val id: String, val username: String, val full_name: String, val role: String, val role_label: String,
    val unit: UnitRef, val side: String, val perms: List<String>, val must_change_password: Boolean,
    val units: List<UnitRef>, val site_mode: String, val unread: Int,
) {
    fun has(p: String) = p in perms
    fun unitsWith(p: String) = units.filter { p in it.perms }
    val district get() = side == "district"
    val exchange get() = has("exchange") && district == (site_mode == "DISTRICT")
    val submissions get() = if (district) has("view") else has("review")
}
@Serializable data class LoginResult(val token: String, val user: Me)
@Serializable data class Page<T>(val total: Int, val page: Int, val pages: Int, val items: List<T>, val counts: Map<String, Int> = emptyMap())
@Serializable data class Items<T>(val items: List<T>)

@Serializable data class DocRow(
    val id: String, val serial: Int, val year: Int, val ref_number: String, val title: String, val doc_type: String,
    val doc_type_label: String, val unit: UnitRef, val issuer: String, val doc_date: String, val received_date: String? = null,
    val status: String, val status_label: String, val is_archived: Boolean, val version: Int, val origin: String? = null,
    val created_at: String, val created_by: String, val attachments_count: Int? = null,
    val exchange_status: String? = null, val exchange_label: String? = null,
)
@Serializable data class FileRef(
    val id: String, val name: String, val ext: String, val size: Long, val uploaded_by: String = "",
    val ocr_status: String = "", val ocr_label: String = "", val text: String = "", val duplicates: List<Duplicate> = emptyList(),
)
@Serializable data class Duplicate(val document_id: String, val ref_number: String, val title: String)
@Serializable data class VersionRef(val number: Int, val reason: String, val created_at: String, val created_by: String)
@Serializable data class VersionFull(val number: Int, val reason: String, val created_at: String, val created_by: String, val data: DocData, val attachments: List<FileRef>)
@Serializable data class DocData(
    val doc_type: String, val doc_type_label: String = "", val ref_number: String, val title: String, val issuer: String, val doc_date: String,
    val received_date: String? = null, val summary: String = "", val notes: String = "",
)
@Serializable data class SubRef(val id: String, val number: String, val status: String, val status_label: String, val revision: Int, val source_version: Int, val created_at: String)
@Serializable data class Doc(
    val id: String, val serial: Int, val year: Int, val ref_number: String, val title: String, val doc_type: String,
    val doc_type_label: String, val unit: UnitRef, val issuer: String, val doc_date: String, val received_date: String? = null,
    val status: String, val status_label: String, val is_archived: Boolean, val version: Int, val origin: String? = null,
    val created_at: String, val created_by: String, val summary: String, val notes: String, val status_note: String,
    val approved_at: String? = null, val approved_by: String? = null, val archived_at: String? = null, val archived_by: String? = null,
    val attachments: List<FileRef>, val versions: List<VersionRef>, val submissions: List<SubRef>, val actions: List<String>,
)
@Serializable data class RegisterRow(val key: String, val label: String, val count: Int)
@Serializable data class Group(val key: String, val label: String, val count: Int)
@Serializable data class ArchiveInfo(
    val total: Int, val years: List<Group>, val types: List<Group>, val units: List<Group>, val districts: List<Group>,
    val retention_years: Int, val retention_due: Int,
)

@Serializable data class SubRow(
    val id: String, val number: String, val title: String, val ref_number: String, val doc_type_label: String, val district: UnitRef,
    val status: String, val status_label: String, val revision: Int, val created_by: String, val created_at: String,
    val sent_at: String? = null, val reviewer: String = "", val via_package: Boolean = false,
)
@Serializable data class SubEvent(val action: String, val status_label: String = "", val note: String = "", val user: String, val side: String, val at: String)
@Serializable data class Sub(
    val id: String, val number: String, val title: String, val ref_number: String, val doc_type_label: String, val district: UnitRef,
    val status: String, val status_label: String, val revision: Int, val source_version: Int, val created_by: String, val created_at: String,
    val sent_at: String? = null, val decided_at: String? = null, val reviewer: String = "", val via_package: Boolean = false,
    val exported_at: String? = null, val data: DocData, val cover_note: String, val decision_note: String, val section_ref: String,
    val files: List<FileRef>, val events: List<SubEvent>, val source_document_id: String? = null, val section_document_id: String? = null,
    val previous_ref: String? = null, val target_units: List<UnitRef> = emptyList(), val actions: List<String>,
)

@Serializable data class Totals(
    val total: Int, val approved: Int, val under_review: Int, val returned: Int, val rejected: Int, val draft: Int, val archived: Int,
)
@Serializable data class Point(val label: String, val value: Int, val key: String = "")
@Serializable data class SubCounts(val enabled: Boolean, @SerialName("new") val fresh: Int, val under_review: Int, val returned: Int, val approved: Int, val rejected: Int)
@Serializable data class Dashboard(val totals: Totals, val types: List<Point>, val submissions: SubCounts, val monthly: List<Point>, val daily: List<Point>)
@Serializable data class StatRow(
    val key: String, val label: String, val total: Int, val approved: Int, val under_review: Int, val returned: Int,
    val rejected: Int, val draft: Int, val archived: Int,
)
@Serializable data class SubStat(val label: String, val total: Int, val pending: Int, val approved: Int, val returned: Int, val rejected: Int)
@Serializable data class CompareRow(val label: String, val current: Int, val previous: Int, val change: Int, val percent: Int? = null)
@Serializable data class Comparison(val from: String, val to: String, val rows: List<CompareRow>)
@Serializable data class Stats(
    val period_label: String, val from: String, val to: String, val entity: String, val doc_type_label: String, val totals: Totals,
    val by_type: List<StatRow>, val by_unit: List<StatRow>, val by_origin: List<StatRow>, val series: List<Point>,
    val submissions: List<SubStat>, val comparison: Comparison? = null,
)

@Serializable data class Grant(val unit: String, val unit_name: String = "", val perms: List<String>)
@Serializable data class UserRow(
    val id: String, val username: String, val full_name: String, val role: String, val role_label: String, val unit: UnitRef,
    val is_active: Boolean, val must_change_password: Boolean, val perms: List<String>, val role_perms: List<String>,
    val allowed_perms: List<String>, val grants: List<Grant>,
)
@Serializable data class RoleOption(val key: String, val label: String, val unit_kind: String, val perms: List<String>, val allowed: List<String>)
@Serializable data class UserOptions(val roles: List<RoleOption>, val units: List<UnitRef>, val grantable: List<String>, val can_grant: Boolean, val internal_units: List<UnitRef>)
@Serializable data class UserCreated(val user: UserRow, val temporary_password: String)
@Serializable data class TempPassword(val temporary_password: String)
@Serializable data class AuditRow(val id: String, val at: String, val user: String, val action: String, val action_label: String, val label: String, val ip: String? = null, val note: String = "")
@Serializable data class Note(val id: String, val title: String, val body: String, val link_type: String, val link_id: String? = null, val created_at: String, val read: Boolean)
@Serializable data class Unread(val unread: Int)
@Serializable data class SessionRow(val id: String, val device: String, val ip: String? = null, val last_used_at: String, val current: Boolean)
@Serializable data class SettingRow(val key: String, val label: String, val value: String, val numeric: Boolean, val min: Int, val max: Int)
@Serializable data class BackupRow(
    val id: String, val kind: String, val status: String, val status_label: String, val filename: String, val size: Long,
    val verified: Boolean, val error: String, val created_at: String,
)
@Serializable data class Peer(val id: String, val name: String, val registered: Boolean, val fingerprint: String? = null)
@Serializable data class PackageRow(val id: String, val direction: String, val peer: String, val items: Int, val user: String, val at: String)
@Serializable data class ExchangeInfo(
    val site_mode: String, val public_key: String, val fingerprint: String, val can_manage_keys: Boolean, val can_exchange: Boolean,
    val peers: List<Peer>, val log: List<PackageRow>,
)
@Serializable data class ImportResult(@SerialName("new") val fresh: Int, val updated: Int, val skipped: Int, val sender: String)
@Serializable data class PageCount(val pages: Int)
@Serializable data class ApiError(val message: String = "", val code: String = "", val fields: Map<String, String> = emptyMap(), val document_id: String? = null)
