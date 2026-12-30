package org.records.app.ui

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.records.app.R

val Navy = Color(0xFF12405A)
val Teal = Color(0xFF1B6E8F)
val Gold = Color(0xFFC99A3B)
val Ink = Color(0xFF1D2B36)
val Muted = Color(0xFF566673)
val Line = Color(0xFFD9E1E7)
val Good = Color(0xFF1C7A4B)
val Warn = Color(0xFF9A5B00)
val Bad = Color(0xFFB3261E)

private val Cairo = FontFamily(Font(R.font.cairo_regular, FontWeight.Normal), Font(R.font.cairo_bold, FontWeight.Bold))
private val colors = lightColorScheme(
    primary = Navy, onPrimary = Color.White, primaryContainer = Color(0xFFDCEAF2), onPrimaryContainer = Navy,
    secondary = Teal, onSecondary = Color.White, secondaryContainer = Color(0xFFE1EEF4), onSecondaryContainer = Navy,
    tertiary = Gold, background = Color(0xFFF4F7F9), onBackground = Ink, surface = Color(0xFFF4F7F9), onSurface = Ink,
    surfaceVariant = Color(0xFFEAF0F4), onSurfaceVariant = Muted, outline = Color(0xFF8B9AA6), outlineVariant = Line, error = Bad,
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color.White, surfaceContainer = Color.White,
    surfaceContainerHigh = Color.White, surfaceContainerHighest = Color(0xFFEAF0F4),
)
private fun t(size: Int, line: Int, w: FontWeight = FontWeight.Normal) =
    TextStyle(fontFamily = Cairo, fontSize = size.sp, lineHeight = line.sp, fontWeight = w)
private val type = Typography(
    displayLarge = t(40, 52, FontWeight.Bold), displayMedium = t(34, 46, FontWeight.Bold), displaySmall = t(30, 40, FontWeight.Bold),
    headlineLarge = t(28, 38, FontWeight.Bold), headlineMedium = t(25, 34, FontWeight.Bold), headlineSmall = t(21, 30, FontWeight.Bold),
    titleLarge = t(19, 28, FontWeight.Bold), titleMedium = t(16, 24, FontWeight.Bold), titleSmall = t(14, 21, FontWeight.Bold),
    bodyLarge = t(16, 25), bodyMedium = t(14, 22), bodySmall = t(12, 19),
    labelLarge = t(15, 22, FontWeight.Bold), labelMedium = t(13, 19, FontWeight.Bold), labelSmall = t(12, 17),
)

@Composable
fun RecordsTheme(content: @Composable () -> Unit) = MaterialTheme(
    colors, Shapes(small = RoundedCornerShape(8.dp), medium = RoundedCornerShape(12.dp), large = RoundedCornerShape(16.dp)), type,
) { CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl, content = content) }
