package com.tiffzy.app.data.model

data class ReviewImageDto(
    val id: Int,
    val url: String,
    val thumbnailUrl: String? = null,
    val mimeType: String? = null
)

data class ReviewRestaurantRef(
    val id: Int,
    val name: String? = null,
    val slug: String? = null,
    val logoUrl: String? = null
)

data class ReviewMenuItemRef(
    val id: Int,
    val name: String? = null
)

data class ReviewDto(
    val id: Int,
    val orderId: Int,
    val orderItemId: Int,
    val restaurantId: Int,
    val restaurantName: String? = null,
    val menuItemId: Int,
    val menuItemName: String? = null,
    val customerName: String? = null,
    val foodRating: Int,
    val packagingRating: Int? = null,
    val deliveryRating: Int? = null,
    val title: String? = null,
    val description: String? = null,
    val isVerifiedPurchase: Boolean = true,
    val verificationStatus: String? = "VERIFIED",
    val moderationStatus: String? = "PUBLISHED",
    val ownerReply: String? = null,
    val ownerRepliedAt: String? = null,
    val editCount: Int = 0,
    val canEdit: Boolean = false,
    val images: List<ReviewImageDto> = emptyList(),
    val createdAt: String? = null,
    val updatedAt: String? = null
)

data class RatingSummaryDto(
    val menuItemId: Int,
    val name: String? = null,
    val averageRating: Double? = null,
    val totalReviews: Int = 0,
    val distribution: Map<String, Int> = emptyMap(),
    val percentages: Map<String, Double> = emptyMap()
)

data class ReviewPaginationDto(
    val page: Int = 1,
    val limit: Int = 20,
    val total: Int = 0,
    val totalPages: Int = 1
)

data class MenuItemReviewsResponse(
    val summary: RatingSummaryDto,
    val reviews: List<ReviewDto> = emptyList(),
    val pagination: ReviewPaginationDto? = null
)

data class OrderItemReviewEligibility(
    val orderItemId: Int,
    val menuItemId: Int? = null,
    val itemName: String,
    val variantName: String? = null,
    val qty: Int = 1,
    val price: Double = 0.0,
    val image: String? = null,
    val eligible: Boolean = false,
    val ineligibleReason: String? = null,
    val review: ReviewDto? = null
)

data class OrderReviewEligibilityResponse(
    val orderId: Int,
    val orderNo: String? = null,
    val orderStatus: String? = null,
    val restaurant: ReviewRestaurantRef? = null,
    val canReviewOrder: Boolean = false,
    val items: List<OrderItemReviewEligibility> = emptyList()
)

data class UploadedReviewPhoto(
    val storageKey: String,
    val mimeType: String,
    val fileSize: Long,
    val localUri: String? = null
)

data class UploadReviewPhotoResponse(
    val photo: UploadedReviewPhoto
)

data class SubmitReviewRequest(
    val orderId: Int,
    val orderItemId: Int,
    val menuItemId: Int,
    val foodRating: Int,
    val packagingRating: Int? = null,
    val deliveryRating: Int? = null,
    val title: String? = null,
    val description: String? = null,
    val images: List<UploadedReviewPhoto> = emptyList()
)

data class EditReviewRequest(
    val foodRating: Int,
    val packagingRating: Int? = null,
    val deliveryRating: Int? = null,
    val title: String? = null,
    val description: String? = null,
    val removeImageIds: List<Int> = emptyList(),
    val newImages: List<UploadedReviewPhoto> = emptyList()
)

data class ReviewSubmitResponse(
    val review: ReviewDto,
    val itemSummary: RatingSummaryDto? = null
)

data class CustomerReviewHistoryResponse(
    val reviews: List<ReviewDto> = emptyList(),
    val pagination: ReviewPaginationDto? = null
)

data class ReportReviewRequest(
    val reason: String,
    val details: String? = null
)
