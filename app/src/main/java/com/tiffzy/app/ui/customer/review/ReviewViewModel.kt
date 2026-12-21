package com.tiffzy.app.ui.customer.review

import android.content.Context
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tiffzy.app.data.model.EditReviewRequest
import com.tiffzy.app.data.model.MenuItemReviewsResponse
import com.tiffzy.app.data.model.OrderReviewEligibilityResponse
import com.tiffzy.app.data.model.RatingSummaryDto
import com.tiffzy.app.data.model.ReportReviewRequest
import com.tiffzy.app.data.model.ReviewDto
import com.tiffzy.app.data.model.SubmitReviewRequest
import com.tiffzy.app.data.model.UploadedReviewPhoto
import com.tiffzy.app.data.remote.RetrofitClient
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody

data class OrderReviewUiState(
    val isLoading: Boolean = false,
    val eligibility: OrderReviewEligibilityResponse? = null,
    val error: String? = null,
    val submittingItemId: Int? = null,
    val uploadingPhotoForItemId: Int? = null,
    val uploadedPhotosByItem: Map<Int, List<UploadedReviewPhoto>> = emptyMap(),
    val successMessage: String? = null
)

data class MenuItemReviewsUiState(
    val isLoading: Boolean = false,
    val summary: RatingSummaryDto? = null,
    val reviews: List<ReviewDto> = emptyList(),
    val sort: String = "recent",
    val selectedStar: Int? = null,
    val error: String? = null
)

class ReviewViewModel : ViewModel() {

    private val api = RetrofitClient.apiService

    private val _orderUiState = MutableStateFlow(OrderReviewUiState())
    val orderUiState: StateFlow<OrderReviewUiState> = _orderUiState.asStateFlow()

    private val _menuReviewsUiState = MutableStateFlow(MenuItemReviewsUiState())
    val menuReviewsUiState: StateFlow<MenuItemReviewsUiState> = _menuReviewsUiState.asStateFlow()

    fun loadOrderReviewEligibility(orderId: Int) {
        viewModelScope.launch {
            _orderUiState.update { it.copy(isLoading = true, error = null, successMessage = null) }
            try {
                val response = api.getOrderReviewEligibility(orderId)
                _orderUiState.update { it.copy(isLoading = false, eligibility = response) }
            } catch (e: Exception) {
                _orderUiState.update {
                    it.copy(isLoading = false, error = e.message ?: "Failed to load review details")
                }
            }
        }
    }

    fun uploadPhotoForItem(context: Context, orderId: Int, orderItemId: Int, uri: Uri) {
        val currentPhotos = _orderUiState.value.uploadedPhotosByItem[orderItemId].orEmpty()
        if (currentPhotos.size >= 5) {
            _orderUiState.update { it.copy(error = "Maximum 5 photos allowed per item review") }
            return
        }

        viewModelScope.launch {
            _orderUiState.update { it.copy(uploadingPhotoForItemId = orderItemId, error = null) }
            try {
                val mimeType = context.contentResolver.getType(uri) ?: "image/jpeg"
                val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                    ?: throw IllegalStateException("Unable to read selected image")
                if (bytes.size > 5 * 1024 * 1024) {
                    throw IllegalArgumentException("Image must be smaller than 5 MB")
                }

                val ext = when (mimeType.lowercase()) {
                    "image/png" -> "png"
                    "image/webp" -> "webp"
                    else -> "jpg"
                }
                val body = bytes.toRequestBody(mimeType.toMediaTypeOrNull())
                val part = MultipartBody.Part.createFormData("file", "review_${orderItemId}.$ext", body)

                val res = api.uploadReviewPhoto(orderId = orderId, file = part)
                val uploaded = res.photo.copy(localUri = uri.toString())
                _orderUiState.update { state ->
                    val updatedList = state.uploadedPhotosByItem[orderItemId].orEmpty() + uploaded
                    state.copy(
                        uploadingPhotoForItemId = null,
                        uploadedPhotosByItem = state.uploadedPhotosByItem + (orderItemId to updatedList)
                    )
                }
            } catch (e: Exception) {
                _orderUiState.update {
                    it.copy(
                        uploadingPhotoForItemId = null,
                        error = e.message ?: "Failed to upload photo"
                    )
                }
            }
        }
    }

    fun removeUploadedPhoto(orderItemId: Int, storageKey: String) {
        _orderUiState.update { state ->
            val filtered = state.uploadedPhotosByItem[orderItemId].orEmpty()
                .filterNot { it.storageKey == storageKey }
            state.copy(uploadedPhotosByItem = state.uploadedPhotosByItem + (orderItemId to filtered))
        }
    }

    fun submitItemReview(
        orderId: Int,
        orderItemId: Int,
        menuItemId: Int,
        foodRating: Int,
        packagingRating: Int?,
        deliveryRating: Int?,
        title: String?,
        description: String?
    ) {
        if (foodRating !in 1..5) {
            _orderUiState.update { it.copy(error = "Please select a star rating from 1 to 5") }
            return
        }
        viewModelScope.launch {
            _orderUiState.update { it.copy(submittingItemId = orderItemId, error = null, successMessage = null) }
            try {
                val photos = _orderUiState.value.uploadedPhotosByItem[orderItemId].orEmpty()
                api.submitReview(
                    SubmitReviewRequest(
                        orderId = orderId,
                        orderItemId = orderItemId,
                        menuItemId = menuItemId,
                        foodRating = foodRating,
                        packagingRating = packagingRating,
                        deliveryRating = deliveryRating,
                        title = title?.trim()?.ifBlank { null },
                        description = description?.trim()?.ifBlank { null },
                        images = photos
                    )
                )
                _orderUiState.update { state ->
                    state.copy(
                        submittingItemId = null,
                        uploadedPhotosByItem = state.uploadedPhotosByItem - orderItemId,
                        successMessage = "Thank you! Your verified review has been published."
                    )
                }
                loadOrderReviewEligibility(orderId)
            } catch (e: Exception) {
                _orderUiState.update {
                    it.copy(
                        submittingItemId = null,
                        error = e.message ?: "Failed to submit review"
                    )
                }
            }
        }
    }

    fun editItemReview(
        orderId: Int,
        orderItemId: Int,
        reviewId: Int,
        foodRating: Int,
        packagingRating: Int?,
        deliveryRating: Int?,
        title: String?,
        description: String?,
        removeImageIds: List<Int>
    ) {
        if (foodRating !in 1..5) {
            _orderUiState.update { it.copy(error = "Please select a star rating from 1 to 5") }
            return
        }
        viewModelScope.launch {
            _orderUiState.update { it.copy(submittingItemId = orderItemId, error = null, successMessage = null) }
            try {
                val newPhotos = _orderUiState.value.uploadedPhotosByItem[orderItemId].orEmpty()
                api.editReview(
                    reviewId = reviewId,
                    request = EditReviewRequest(
                        foodRating = foodRating,
                        packagingRating = packagingRating,
                        deliveryRating = deliveryRating,
                        title = title?.trim()?.ifBlank { null },
                        description = description?.trim()?.ifBlank { null },
                        removeImageIds = removeImageIds,
                        newImages = newPhotos
                    )
                )
                _orderUiState.update { state ->
                    state.copy(
                        submittingItemId = null,
                        uploadedPhotosByItem = state.uploadedPhotosByItem - orderItemId,
                        successMessage = "Your review has been updated."
                    )
                }
                loadOrderReviewEligibility(orderId)
            } catch (e: Exception) {
                _orderUiState.update {
                    it.copy(
                        submittingItemId = null,
                        error = e.message ?: "Failed to update review"
                    )
                }
            }
        }
    }

    fun clearBanner() {
        _orderUiState.update { it.copy(error = null, successMessage = null) }
    }

    fun loadMenuItemReviews(menuItemId: Int, sort: String = _menuReviewsUiState.value.sort, rating: Int? = _menuReviewsUiState.value.selectedStar) {
        viewModelScope.launch {
            _menuReviewsUiState.update { it.copy(isLoading = true, sort = sort, selectedStar = rating, error = null) }
            try {
                val res: MenuItemReviewsResponse = api.getMenuItemReviews(
                    menuItemId = menuItemId,
                    sort = sort,
                    rating = rating
                )
                _menuReviewsUiState.update {
                    it.copy(
                        isLoading = false,
                        summary = res.summary,
                        reviews = res.reviews
                    )
                }
            } catch (e: Exception) {
                _menuReviewsUiState.update {
                    it.copy(isLoading = false, error = e.message ?: "Unable to load reviews")
                }
            }
        }
    }

    fun reportReview(reviewId: Int, reason: String) {
        viewModelScope.launch {
            try {
                api.reportReview(reviewId, ReportReviewRequest(reason = reason))
            } catch (_: Exception) {
            }
        }
    }
}
